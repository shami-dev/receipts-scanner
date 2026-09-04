import {
	type ChangeEvent,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	data,
	Link,
	redirect,
	useFetcher,
	useNavigation,
	useSubmit,
} from "react-router";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Panel } from "~/components/ui/panel";
import { StatusBadge } from "~/components/ui/status-badge";
import { BatchFooter } from "~/components/upload/batch-footer";
import { Dropzone } from "~/components/upload/dropzone";
import { FileRow } from "~/components/upload/file-row";
import { FileThumb } from "~/components/upload/file-thumb";
import { QuotaFacts, scansLeftLabel } from "~/components/upload/quota";
import {
	preflightReceipt,
	readReceiptFile,
	uploadToCloudinary,
} from "~/lib/cloudinary-upload.client";
import {
	type DETECTABLE_FILE_TYPES,
	NOT_SUPPORTED_MESSAGE,
} from "~/lib/file-type";
import { formatCurrency, formatDate } from "~/lib/format";
import { listPendingReceipts } from "~/lib/pending-receipt.server";
import {
	consumeDailyQuota,
	dailyLimitMessage,
	peekDailyQuota,
	quotaResetLabel,
} from "~/lib/rate-limit.server";
import {
	ingestReceiptFile,
	partitionByNearDuplicate,
} from "~/lib/receipt-ingest.server";
import {
	ACCEPTED_EXTENSIONS,
	ACCEPTED_MIME_TYPES,
	DUPLICATE_MESSAGE,
	FILE_TOO_LARGE_MESSAGE,
	MAX_BATCH_FILES,
	MAX_FILE_SIZE_BYTES,
	type ReceiptUploadTicket,
	TOO_MANY_FILES_MESSAGE,
	type UploadedFileRef,
	UploadedFileRefSchema,
} from "~/lib/receipt-upload";
import { requireUser } from "~/lib/require-user.server";
import {
	type BatchFailedEntry,
	type BatchOkEntry,
	type BatchSkippedEntry,
	dismissLastUploadBatch,
	getLastUploadBatch,
	markSkippedEntryScanned,
	setLastUploadBatch,
} from "~/lib/upload-batch.server";

import type { Route } from "./+types/upload";

/**
 * The action's non-redirect outcomes, typed once so callers need no cast.
 *
 * `error` is a whole-request failure — nothing was uploaded. The batch's own
 * results (`ok`/`failed`) are not part of this any more — they are persisted
 * (`~/lib/upload-batch.server`) and read back through the loader, which React
 * Router already revalidates after every action on this page.
 */
function actionResult(
	body: {
		error?: string;
		/** The daily cap refused the batch — the quota panel, not an alert. */
		quotaExhausted?: boolean;
	},
	status: number,
) {
	return data(body, { status });
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const expired = url.searchParams.get("expired") === "1";

	// Independent reads, run concurrently rather than three round trips in a
	// row.
	const [pendingEntries, snapshot, lastBatchRow] = await Promise.all([
		listPendingReceipts(user.id),
		peekDailyQuota(user.id, "receipt_upload"),
		// Persisted so it survives a reload, and so a fully-successful batch —
		// which redirects straight into the first review and never returns
		// `actionData` — is still visible on a later visit to this page.
		getLastUploadBatch(user.id),
	]);

	// Five files become five independent reviews, and a user who confirms two
	// and closes the tab has no other way back to the other three. The item
	// count and age both come free off the row the draft already is.
	const pending = pendingEntries.map((entry) => ({
		token: entry.id,
		filename: entry.filename,
		store: entry.extracted.store.name,
		totalCents: entry.extracted.receipt.totalPaidCents,
		currency: entry.extracted.receipt.currency,
		itemCount: entry.extracted.receipt.items.length,
		createdAt: entry.createdAt.toISOString(),
		needsReviewCount:
			entry.extracted.receipt.reconciliation?.failures.length ?? 0,
	}));

	const quota = {
		used: snapshot.used,
		remaining: snapshot.remaining,
		limit: snapshot.limit,
		resetLabel: quotaResetLabel(snapshot.resetAt),
	};

	// `lastBatchRow.ok` is a frozen snapshot of what a batch scanned — it is
	// never pruned when a review is saved or discarded, on purpose (see the
	// `last_upload_batch` schema comment: it's a record of what ran, not a
	// worklist). Its `status` (`markBatchEntryOutcome`) says how each entry's
	// review actually ended, which is what keeps a handled file from still
	// offering a dead "Review" link and lets the row say which way it went.
	// `pendingIds` is only a fallback for entries written before `status`
	// existed: enough to say whether one of those is still open, not which
	// way a finished one went, hence "handled" rather than a guess.
	const pendingIds = new Set(pendingEntries.map((entry) => entry.id));
	const lastBatch = lastBatchRow
		? {
				createdAt: lastBatchRow.createdAt.toISOString(),
				ok: lastBatchRow.ok.map((entry) => ({
					...entry,
					displayStatus:
						entry.status ??
						(pendingIds.has(entry.token)
							? ("open" as const)
							: ("handled" as const)),
				})),
				failed: lastBatchRow.failed,
				skipped: lastBatchRow.skipped,
				version: lastBatchRow.version,
			}
		: null;

	return { expired, pending, quota, lastBatch };
}

export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);

	const formData = await request.formData();

	if (formData.get("intent") === "dismiss-last-batch") {
		const version = formData.get("version");
		if (typeof version === "string") {
			await dismissLastUploadBatch(user.id, version);
		}
		return actionResult({}, 200);
	}

	const entries = formData
		.getAll("files")
		.filter((entry): entry is string => typeof entry === "string");

	if (entries.length === 0) {
		return actionResult({ error: "Please upload a receipt file." }, 400);
	}

	// The browser caps the selection too, but its copy of the number is a
	// courtesy — this is the one that binds.
	//
	// Counted on the raw entries rather than the deduplicated set below, so
	// six entries that happen to contain a repeat are refused rather than
	// quietly accepted as five. The browser never sends that, which is the
	// point: a submission that does not look like one this app produced is
	// turned away before it decides anything.
	if (entries.length > MAX_BATCH_FILES) {
		return actionResult({ error: TOO_MANY_FILES_MESSAGE }, 400);
	}

	let refs: UploadedFileRef[];
	try {
		refs = entries.map((entry) =>
			UploadedFileRefSchema.parse(JSON.parse(entry)),
		);
	} catch {
		return actionResult({ error: "Please upload a receipt file." }, 400);
	}

	// Two copies of the same file in one selection are the same content hash,
	// so they are the same stored blob and the same review. Caught here as well
	// as in the browser because the count below is what gets charged.
	//
	// `Map` keeps the last entry for a repeated key, so a file submitted twice
	// under two names is reported under the second one. Either name describes
	// the same bytes and the same review, so which one survives does not
	// matter.
	const unique = [...new Map(refs.map((ref) => [ref.hash, ref])).values()];

	// A file whose photo looks like a receipt already saved is set aside here,
	// before anything below is charged — the only point that can actually save
	// the scan and the quota slot, since `ingestReceiptFile` only runs after
	// the slot is spent (see its own doc comment). `forceIngest` is how "Scan
	// anyway" opts a specific file back in.
	const { toScan, skipped: skippedMatches } = await partitionByNearDuplicate(
		user.id,
		unique,
	);
	const skipped: BatchSkippedEntry[] = skippedMatches.map(
		({ ref, exact, receipt }) => ({
			filename: ref.filename,
			hash: ref.hash,
			fileType: ref.fileType,
			exact,
			matchedReceipt: {
				store: receipt.store,
				transactionDate: receipt.transactionDate.toISOString(),
				totalPaidCents: receipt.totalPaidCents,
				currency: receipt.currency,
			},
		}),
	);

	const ok: BatchOkEntry[] = [];
	const failed: BatchFailedEntry[] = [];

	if (toScan.length > 0) {
		// Every slot is claimed in one atomic statement before any extraction
		// starts: a batch that does not fit is refused whole, rather than paying
		// for four files and failing on the fifth with nothing able to refund it.
		// Claimed for `toScan.length`, not `unique.length` — a skipped file was
		// never going to be scanned, so it was never going to cost a slot either.
		const quota = await consumeDailyQuota(user.id, "receipt_upload", {
			count: toScan.length,
		});
		if (!quota.allowed) {
			return actionResult(
				{
					error: dailyLimitMessage(quota, "receipt_upload"),
					quotaExhausted: true,
				},
				429,
			);
		}

		// Concurrent, not sequential: at a 20s p50 five files in series would be
		// ~100s and could reach ~340s at p95, which no 300s ceiling survives.
		// Together they cost about what the slowest one does.
		const results = await Promise.all(
			toScan.map(async (ref) => ({
				ref,
				result: await ingestReceiptFile({ ...ref, userId: user.id }),
			})),
		);

		for (const { ref, result } of results) {
			if (result.ok) {
				ok.push({
					filename: ref.filename,
					token: result.token,
					needsReviewCount: result.needsReviewCount,
				});
			} else {
				failed.push({
					filename: ref.filename,
					message: result.message,
					fix: result.fix,
				});
			}
		}
	}

	// Nothing worked and there is only one thing to say: say it as an error,
	// so a single failed upload reads exactly as it did before batching. Not a
	// "batch" this page ever showed a panel for, so nothing is persisted here.
	if (ok.length === 0 && failed.length === 1 && skipped.length === 0) {
		return actionResult({ error: failed[0].message }, 400);
	}

	// "Scan anyway" on one previously-skipped file resubmits just that file —
	// its own batch row already exists, with siblings that may still be open
	// reviews. A plain `setLastUploadBatch` would *replace* that row, and
	// `batchProgress`/`nextPendingBatchToken` read whatever row currently
	// exists — so the moment one skipped file got scanned anyway, the rest of
	// its batch would silently lose their "N of M" progress. Merging the result
	// into the existing row instead keeps them intact. (A failure here is
	// already caught by the early return above, since a lone `forceIngest`
	// submission that fails is `ok.length === 0, failed.length === 1,
	// skipped.length === 0` — so `ok[0]` below is always the success.)
	const scanningAPreviouslySkippedFile =
		unique.length === 1 && unique[0].forceIngest === true;

	if (scanningAPreviouslySkippedFile) {
		if (ok.length === 1) {
			await markSkippedEntryScanned(user.id, unique[0].hash, ok[0]);
		}
	} else {
		await setLastUploadBatch(user.id, { ok, failed, skipped });
	}

	if (failed.length === 0 && ok.length > 0) {
		// Straight into the first review, exactly as a single upload has always
		// done. The rest are reachable from there and from this page.
		//
		// "First" is the first file submitted, which is not necessarily the one
		// the review page will call "Receipt 1 of 5": that ordering is by row
		// creation, and the rows are created as concurrent extractions finish.
		// Only the label is affected — every review in the batch is reachable
		// either way.
		return redirect(`/upload/review?token=${encodeURIComponent(ok[0].token)}`);
	}

	return actionResult({}, 200);
}

/** One file the user has picked, and what the pre-flight said about it. */
type SelectedFile = {
	/** Stable across re-renders so React keys survive a removal. */
	key: string;
	file: File;
	/** A local `URL.createObjectURL`, or null for a format it cannot render. */
	objectUrl: string | null;
	status: "checking" | "ready" | "duplicate" | "resumable" | "error";
	hash?: string;
	fileType?: (typeof DETECTABLE_FILE_TYPES)[number];
	upload?: ReceiptUploadTicket;
	/** A picture of the stored copy, when the server had one to give. */
	thumbnailUrl?: string;
	resumable?: { token: string; filename: string };
	/** Set on a duplicate: the saved receipt this file's bytes already produced. */
	matchedReceipt?: {
		store: string;
		transactionDate: string;
		totalPaidCents: number;
		currency: string;
	};
	message?: string;
	/** Set by "Start over": drop the open review and extract again. */
	startOver?: boolean;
};

/** A row whose pre-flight came back: it knows what the file is. */
type CheckedFile = SelectedFile & {
	hash: string;
	fileType: (typeof DETECTABLE_FILE_TYPES)[number];
};

/**
 * Only these two render from a local `File`. A HEIC will not decode outside
 * Safari and a PDF will not decode at all, so those get a typed tile instead
 * of a broken image — replaced by the server's thumbnail if the file turns out
 * to be one Cloudinary already holds.
 */
const LOCALLY_RENDERABLE = ["image/jpeg", "image/png"];

function formatFileSize(bytes: number) {
	if (bytes >= 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}
	if (bytes >= 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${bytes} B`;
}

/** The short label on the tile that stands in for an unrenderable format. */
function fileLabel(name: string): string {
	const dot = name.lastIndexOf(".");
	const ext = dot > 0 ? name.slice(dot + 1).toUpperCase() : "FILE";
	return ext.slice(0, 4);
}

/**
 * How a "This batch" row that is no longer open reads. "saved"/"discarded"
 * come straight from `markBatchEntryOutcome`; "handled" is only the fallback
 * for a row written before that field existed, where the outcome is genuinely
 * unknown — see the loader's `displayStatus` comment.
 */
const BATCH_OUTCOME_BADGE: Record<
	"saved" | "discarded" | "handled",
	{ label: string; tone: "success" | "neutral" }
> = {
	saved: { label: "Saved", tone: "success" },
	discarded: { label: "Discarded", tone: "neutral" },
	handled: { label: "Handled", tone: "neutral" },
};

/** "left off …" phrasing for an unfinished review, from its creation time. */
function leftOffAge(iso: string): string {
	const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
	if (days <= 0) return "earlier today";
	if (days === 1) return "yesterday";
	return `${days} days ago`;
}

/** The badge and copy a selected row shows for each pre-flight verdict. */
function rowBadge(row: SelectedFile) {
	switch (row.status) {
		case "checking":
			return <StatusBadge tone="checking">Checking</StatusBadge>;
		case "ready":
			return <StatusBadge tone="success">Ready</StatusBadge>;
		case "duplicate":
			return (
				<>
					<StatusBadge tone="neutral">Already scanned</StatusBadge>
					<span className="text-xs text-base-content/70">
						excluded · no charge
					</span>
				</>
			);
		case "error":
			return <StatusBadge tone="error">Can&apos;t scan</StatusBadge>;
		case "resumable":
			return row.startOver ? (
				<StatusBadge tone="success">Will scan again</StatusBadge>
			) : (
				<StatusBadge tone="warning">Unfinished review</StatusBadge>
			);
	}
}

/** The secondary line under a selected row's name. */
function rowDetail(row: SelectedFile): string | null {
	switch (row.status) {
		case "checking":
			return "Checking against your library — free, no scan spent.";
		case "ready":
			return `${formatFileSize(row.file.size)} · new to your library`;
		case "resumable":
			return "You started reviewing this one earlier.";
		case "duplicate":
			// `timeZone: "UTC"` matches this app's other date-display convention
			// (`toDateInputValue`, `app/lib/receipt-draft.ts`) of reading the
			// stored date as printed rather than letting `Intl` reinterpret it in
			// the viewer's own timezone, which can slide it a day either way.
			return row.matchedReceipt
				? `${row.matchedReceipt.store} · ${formatDate(
						new Date(row.matchedReceipt.transactionDate),
						undefined,
						{ day: "numeric", month: "short", timeZone: "UTC" },
					)} · ${formatCurrency(
						row.matchedReceipt.totalPaidCents,
						row.matchedReceipt.currency,
					)}`
				: (row.message ?? null);
		default:
			return row.message ?? null;
	}
}

/** The secondary line for a file the batch set aside as a near-duplicate. */
function skippedDetail(entry: BatchSkippedEntry): string {
	const { store, transactionDate, totalPaidCents, currency } =
		entry.matchedReceipt;
	// Same `timeZone: "UTC"` convention as `rowDetail`'s "duplicate" case.
	const when = formatDate(new Date(transactionDate), undefined, {
		day: "numeric",
		month: "short",
		timeZone: "UTC",
	});
	return `${store} · ${when} · ${formatCurrency(totalPaidCents, currency)} is already in your library. Not scanned, so no scan was spent.`;
}

export default function Upload({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { expired, pending, quota, lastBatch } = loaderData;
	const [isDragging, setIsDragging] = useState(false);
	const [selected, setSelected] = useState<SelectedFile[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
	// Checking is per row, so it is a row's status rather than a page phase.
	// "uploading" is the browser sending files to Cloudinary; "submitted" is
	// between that and the action's redirect, where `navigation.state` has not
	// caught up yet.
	const [phase, setPhase] = useState<"idle" | "uploading" | "submitted">(
		"idle",
	);
	// How many files the in-flight submission covers, kept only for display:
	// `clearSubmittedRows` empties `selected` the moment those files are handed
	// off (see its own doc comment), so by the time a single-file submission's
	// extraction is still running there is nothing left in `selected` to read a
	// count from. Without this, the wait for a redirect that can take up to a
	// minute looked exactly like the page had reset to empty.
	const [submittingCount, setSubmittingCount] = useState(0);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const navigation = useNavigation();
	const submit = useSubmit();
	const isSubmitting = navigation.state === "submitting";

	const serverError = actionData?.error;
	const okResults = lastBatch?.ok ?? [];
	const failedResults = lastBatch?.failed ?? [];
	const skippedResults = lastBatch?.skipped ?? [];
	// The rows still worth landing on — the rest were already saved or
	// discarded, so "Start reviewing" must not point at one of those.
	const openOkResults = okResults.filter(
		(entry) => entry.displayStatus === "open",
	);
	const dismissLastBatch = useFetcher();
	// The loader revalidates after the action, so `quota.remaining` is already
	// fresh here — the flag just distinguishes "you hit the cap on that submit"
	// from a cap that was already spent when the page loaded.
	const quotaExhausted =
		quota.remaining <= 0 || actionData?.quotaExhausted === true;

	// An object URL is a document-lifetime reference to the file's bytes, so
	// the rows that own one have to give it back. Removing a row revokes its
	// own; this covers the rest when the page goes away.
	//
	// The rows are read through a ref rather than the effect's dependencies:
	// depending on `selected` would run the cleanup on every list change and
	// revoke URLs that are still on screen.
	const selectedRef = useRef<SelectedFile[]>(selected);
	selectedRef.current = selected;
	useEffect(() => {
		return () => {
			for (const row of selectedRef.current) {
				if (row.objectUrl) URL.revokeObjectURL(row.objectUrl);
			}
		};
	}, []);

	// A redirect (the all-scanned case) never gets here — the page navigates
	// away. Every other outcome (a failure, or now a skipped file) answers with
	// a plain 200 and stays on this page, so nothing was ever resetting `phase`
	// back to "idle" for them: the Scan button and every row's controls would
	// stay disabled until the next full reload. `navigation.state` settling
	// back to "idle" is the signal that the action has actually finished.
	//
	// A layout effect, not a plain one: the freshly-loaded `lastBatch` and this
	// reset both land in the same commit as the response, but a plain `useEffect`
	// runs after the browser paints — which would flash the "Scanning N
	// receipts…" placeholder underneath the "This batch" panel for one frame
	// once the real results are already in.
	useLayoutEffect(() => {
		if (phase === "submitted" && navigation.state === "idle") {
			setPhase("idle");
			setSubmittingCount(0);
		}
	}, [phase, navigation.state]);

	function updateRow(key: string, patch: Partial<SelectedFile>) {
		setSelected((rows) =>
			rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
		);
	}

	function removeRow(key: string) {
		setSelected((rows) => {
			const row = rows.find((candidate) => candidate.key === key);
			if (row?.objectUrl) URL.revokeObjectURL(row.objectUrl);
			return rows.filter((candidate) => candidate.key !== key);
		});
		setClientError(null);
	}

	function clearAll() {
		setSelected((rows) => {
			for (const row of rows) {
				if (row.objectUrl) URL.revokeObjectURL(row.objectUrl);
			}
			return [];
		});
		setClientError(null);
	}

	/**
	 * Drops rows that have just been handed to the server, by key.
	 *
	 * Once a file is submitted, its outcome — scanned, skipped as a
	 * near-duplicate, or failed — is told by the "This batch" panel above,
	 * which the loader keeps in sync with the server. Leaving the row behind in
	 * the live selection list left two answers on screen for the same file: a
	 * stale "Ready" here and the real outcome up there.
	 */
	function clearSubmittedRows(keys: readonly string[]) {
		if (keys.length === 0) return;
		setSelected((rows) => {
			for (const row of rows) {
				if (keys.includes(row.key) && row.objectUrl) {
					URL.revokeObjectURL(row.objectUrl);
				}
			}
			return rows.filter((row) => !keys.includes(row.key));
		});
	}

	/**
	 * Reads a file, asks the server about it, and badges its row.
	 *
	 * Run per file and concurrently: the pre-flight is a hash-only JSON round
	 * trip, so checking five costs about what checking one does, and the user
	 * learns a receipt is a duplicate while picking rather than after paying.
	 */
	async function checkRow(row: SelectedFile) {
		try {
			const read = await readReceiptFile(row.file);
			if (!read.fileType) {
				updateRow(row.key, {
					status: "error",
					message: NOT_SUPPORTED_MESSAGE,
				});
				return;
			}

			const preflight = await preflightReceipt(read.hash, read.fileType);
			const common = {
				hash: read.hash,
				fileType: read.fileType,
				thumbnailUrl: preflight.thumbnailUrl,
			};

			if (preflight.duplicate) {
				updateRow(row.key, {
					...common,
					status: "duplicate",
					message: DUPLICATE_MESSAGE,
					matchedReceipt: preflight.matchedReceipt,
				});
				return;
			}
			if (preflight.resumable) {
				// An unfinished review already exists for this exact file. The
				// user chooses; neither choice re-uploads, since the bytes are
				// already stored.
				updateRow(row.key, {
					...common,
					status: "resumable",
					resumable: preflight.resumable,
				});
				return;
			}
			if (!preflight.upload) {
				updateRow(row.key, {
					...common,
					status: "error",
					message: "Could not check receipt. Please try again.",
				});
				return;
			}

			updateRow(row.key, {
				...common,
				status: "ready",
				upload: preflight.upload,
			});
		} catch (err) {
			updateRow(row.key, {
				status: "error",
				message:
					err instanceof Error
						? err.message
						: "Could not check receipt. Please try again.",
			});
		}
	}

	function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
		const picked = Array.from(e.currentTarget.files ?? []);
		// The input is cleared either way: it is a picker, not the source of
		// truth, and leaving a value there would stop the same file being
		// picked again after it was removed from the list.
		e.currentTarget.value = "";
		if (picked.length === 0) return;

		setClientError(null);

		const accepted: SelectedFile[] = [];
		let rejection: string | null = null;

		for (const file of picked) {
			if (selected.length + accepted.length >= MAX_BATCH_FILES) {
				rejection = TOO_MANY_FILES_MESSAGE;
				break;
			}

			// A hint, not a check: the format is decided on the file's bytes,
			// here and again on the server. The size is a real check — the
			// browser is what uploads now, so this is the last point before it
			// spends one.
			const looksSupported =
				ACCEPTED_MIME_TYPES.includes(file.type) ||
				ACCEPTED_EXTENSIONS.some((ext) =>
					file.name.toLowerCase().endsWith(ext),
				);
			if (!looksSupported) {
				rejection = "Only PDF, JPEG, PNG, or HEIC files are allowed.";
				continue;
			}
			if (file.size > MAX_FILE_SIZE_BYTES) {
				rejection = FILE_TOO_LARGE_MESSAGE;
				continue;
			}
			// The same file picked twice, caught before it costs a round trip.
			// The content hash catches the rest, once it is known.
			const alreadyListed = [...selected, ...accepted].some(
				(row) =>
					row.file.name === file.name &&
					row.file.size === file.size &&
					row.file.lastModified === file.lastModified,
			);
			if (alreadyListed) continue;

			accepted.push({
				key: `${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
				file,
				objectUrl: LOCALLY_RENDERABLE.includes(file.type)
					? URL.createObjectURL(file)
					: null,
				status: "checking",
			});
		}

		if (rejection) setClientError(rejection);
		if (accepted.length === 0) return;

		setSelected((rows) => [...rows, ...accepted]);
		for (const row of accepted) void checkRow(row);
	}

	/**
	 * Hands the action a content hash and a name per file. The files are
	 * already in Cloudinary — this POST is a few hundred bytes each whatever
	 * the receipts weigh. Left in the "submitted" phase rather than "idle": the
	 * button must stay disabled through the gap between this call returning and
	 * `navigation.state` becoming "submitting", or a fast double-click could
	 * fire the action twice.
	 *
	 * Both callers — `handleSubmit` and `scanAnyway` — already have `refs` as
	 * the definitive list of what is being sent, so `submittingCount` is set
	 * here rather than by each caller separately: `scanAnyway` calls this
	 * directly, bypassing `handleSubmit`, and would otherwise leave the count
	 * at whatever it last was (typically 0) while its own scan runs.
	 */
	function submitUpload(refs: UploadedFileRef[]) {
		setSubmittingCount(refs.length);
		const submitFormData = new FormData();
		for (const ref of refs) {
			submitFormData.append(
				"files",
				JSON.stringify({ ...ref, filename: ref.filename.slice(0, 255) }),
			);
		}
		submit(submitFormData, {
			method: "post",
			encType: "application/x-www-form-urlencoded",
		});
		setPhase("submitted");
	}

	/**
	 * "Scan anyway" on a file the batch set aside as a near-duplicate. No
	 * re-upload: its bytes are already in Cloudinary from the original
	 * submission, so this is the same content-hash-and-name round trip
	 * `submitUpload` always sends — just this one file, with `forceIngest` set
	 * so the action's near-duplicate check lets it straight through.
	 */
	function scanAnyway(entry: BatchSkippedEntry) {
		submitUpload([
			{
				hash: entry.hash,
				fileType: entry.fileType,
				filename: entry.filename,
				forceIngest: true,
			},
		]);
	}

	/**
	 * The rows that will actually be sent: ready, plus any told to start over.
	 *
	 * The predicate narrows rather than just filtering, because a row only has
	 * a hash and a file type once its pre-flight came back — and those two are
	 * the whole payload. Nothing without them can be submitted, and the type
	 * says so instead of an assertion at the call site.
	 */
	function submittableRows(rows: SelectedFile[]): CheckedFile[] {
		return rows.filter(
			(row): row is CheckedFile =>
				row.hash !== undefined &&
				row.fileType !== undefined &&
				(row.status === "ready" ||
					(row.status === "resumable" && row.startOver === true)),
		);
	}

	async function handleSubmit(e?: React.FormEvent<HTMLFormElement>) {
		e?.preventDefault();
		setClientError(null);

		const rows = submittableRows(selected);
		if (rows.length === 0) {
			setClientError(
				selected.length === 0
					? "Please upload a receipt file."
					: "None of the selected files are ready to scan.",
			);
			return;
		}

		setPhase("uploading");

		// Uploaded concurrently for the same reason they are extracted
		// concurrently: five small files should not take five times as long as
		// one. Each upload catches its own failure and reports it per row —
		// collapsing the whole batch into one banner used to leave every row
		// still reading "Ready", including the one that failed.
		const outcomes = await Promise.all(
			rows.map(async (row) => {
				try {
					// A start-over row has no ticket — its bytes are already in
					// Cloudinary, so there is nothing to send.
					if (row.upload) {
						await uploadToCloudinary(row.file, row.upload);
					}
					return { row, ok: true as const };
				} catch (err) {
					return {
						row,
						ok: false as const,
						message:
							err instanceof Error
								? err.message
								: "This file couldn't be uploaded. Please try again.",
					};
				}
			}),
		);

		// Built in order, so the submitted order is still the order on screen.
		const refs: UploadedFileRef[] = [];
		const failures: string[] = [];
		for (const outcome of outcomes) {
			if (outcome.ok) {
				refs.push({
					hash: outcome.row.hash,
					fileType: outcome.row.fileType,
					filename: outcome.row.file.name,
					...(outcome.row.startOver ? { discardPending: true } : {}),
				});
			} else {
				failures.push(outcome.row.file.name);
				updateRow(outcome.row.key, {
					status: "error",
					message: outcome.message,
				});
			}
		}

		if (failures.length > 0) {
			setClientError(
				failures.length === rows.length
					? "None of your receipts could be uploaded. Check the files and try again."
					: `${failures.length} of ${rows.length} files couldn't be uploaded — remove or replace the flagged ${
							failures.length === 1 ? "one" : "ones"
						}, then scan again.`,
			);
			setPhase("idle");
			return;
		}

		// These rows are the server's to report on now — via the redirect this
		// triggers on a full success, or via "This batch" (scanned, skipped,
		// failed) for anything else. Cleared here rather than left to keep
		// showing whatever their pre-flight status happened to be.
		clearSubmittedRows(outcomes.map((outcome) => outcome.row.key));
		submitUpload(refs);
	}

	const readyCount = submittableRows(selected).length;
	const isBusy = phase !== "idle" || isSubmitting;
	const isChecking = selected.some((row) => row.status === "checking");
	const hasResults =
		okResults.length > 0 ||
		failedResults.length > 0 ||
		skippedResults.length > 0;

	// "This batch" panel's header line. Built from whichever counts are
	// non-zero rather than a fixed "N scanned · M failed" — that fixed shape
	// used to be fine because a batch always had at least one scanned or failed
	// entry, which is no longer true now that a batch can be entirely skipped.
	const batchMetaParts: string[] = [];
	if (okResults.length > 0) batchMetaParts.push(`${okResults.length} scanned`);
	if (failedResults.length > 0) {
		batchMetaParts.push(`${failedResults.length} failed`);
	}
	if (skippedResults.length > 0) {
		batchMetaParts.push(`${skippedResults.length} skipped`);
	}
	const batchMeta = batchMetaParts.join(" · ");

	// The footer's "counted" total is only ever, and only ever was, the files
	// that actually spent a scan — `skipped` never has, which is the point of
	// this whole feature, so it gets a separate, explicit "not charged" clause
	// rather than folding into the same count.
	const chargedCount = okResults.length + failedResults.length;
	const batchFooterText =
		chargedCount > 0
			? `${chargedCount} ${chargedCount === 1 ? "scan" : "scans"} counted${
					skippedResults.length > 0
						? ` · ${skippedResults.length} skipped, not charged`
						: ""
				}`
			: "No scans counted — nothing here was new.";

	// Every selected row came back a duplicate: there is nothing to scan, and a
	// disabled Scan button is a dead end — so the footer is replaced by a panel
	// that states the outcome.
	const allDuplicates =
		selected.length > 0 && selected.every((row) => row.status === "duplicate");

	const scanState: "idle" | "uploading" | "scanning" =
		phase === "uploading"
			? "uploading"
			: isSubmitting || phase === "submitted"
				? "scanning"
				: "idle";

	const excludedCount = selected.filter(
		(row) => row.status === "duplicate",
	).length;
	const checkingCount = selected.filter(
		(row) => row.status === "checking",
	).length;
	const waitingCount = selected.filter(
		(row) => row.status === "resumable" && !row.startOver,
	).length;
	const footerParts: string[] = [];
	if (excludedCount > 0) {
		footerParts.push(`${excludedCount} already scanned, excluded`);
	}
	if (waitingCount > 0) {
		footerParts.push(`${waitingCount} waiting on your choice`);
	}
	if (checkingCount > 0) {
		footerParts.push(`${checkingCount} still checking`);
	}

	const dragProps = {
		onDragOver: (e: React.DragEvent<HTMLLabelElement>) => {
			e.preventDefault();
			setIsDragging(true);
		},
		onDragLeave: () => setIsDragging(false),
		onDrop: () => setIsDragging(false),
	};

	return (
		<main className="container mx-auto flex flex-col gap-6">
			<header>
				<h1 className="text-2xl font-bold">Upload receipts</h1>
				<p className="mt-1 text-base-content/70">
					Up to {MAX_BATCH_FILES} files at a time. Each one is checked against
					your library before anything is scanned.
				</p>
			</header>

			{expired && (
				<Panel tone="warning" className="px-5 py-4">
					<p className="text-sm">
						We couldn&apos;t find that review — it may have been completed or
						replaced. Please upload your receipt again.
					</p>
				</Panel>
			)}

			<noscript>
				<div className="alert alert-warning">
					<span>
						Uploading a receipt needs JavaScript: your browser sends the file to
						our image host directly, which is what lets a full-size photo
						through.
					</span>
				</div>
			</noscript>

			{hasResults && lastBatch && (
				<Panel
					tone="neutral"
					title={
						// Local time on purpose, unlike a receipt's own printed date
						// (`rowDetail`'s "duplicate" case): this is "when the action
						// ran," which should read in the viewer's own clock, not a
						// fixed calendar fact that must survive a timezone change.
						`This batch · ${formatDate(
							new Date(lastBatch.createdAt),
							undefined,
							{
								day: "numeric",
								month: "short",
								hour: "2-digit",
								minute: "2-digit",
							},
						)}`
					}
					meta={
						<span className="flex items-center gap-3">
							{batchMeta}
							<dismissLastBatch.Form method="post">
								<input type="hidden" name="intent" value="dismiss-last-batch" />
								<input type="hidden" name="version" value={lastBatch.version} />
								<button
									type="submit"
									disabled={dismissLastBatch.state !== "idle"}
									className="link link-hover text-xs text-base-content/70"
								>
									Dismiss
								</button>
							</dismissLastBatch.Form>
						</span>
					}
					divided
					footer={
						<div className="flex flex-wrap items-center justify-between gap-4">
							<p className="text-xs text-base-content/70">
								{batchFooterText} ·{" "}
								<span className="font-mono">
									{scansLeftLabel(quota.remaining, quota.limit)}
								</span>
							</p>
							{openOkResults.length > 0 && (
								<Link
									className="btn btn-sm btn-primary"
									to={`/upload/review?token=${encodeURIComponent(openOkResults[0].token)}`}
								>
									Start reviewing · {openOkResults.length}{" "}
									{openOkResults.length === 1 ? "receipt" : "receipts"}
								</Link>
							)}
						</div>
					}
				>
					{okResults.map((entry) =>
						entry.displayStatus === "open" ? (
							<FileRow
								key={entry.token}
								align="center"
								thumb={
									<FileThumb size="md" label={fileLabel(entry.filename)} />
								}
								title={entry.filename}
								badges={<StatusBadge tone="success">Scanned</StatusBadge>}
								detail={
									entry.needsReviewCount > 0
										? `${entry.needsReviewCount} ${entry.needsReviewCount === 1 ? "item" : "items"} need a look`
										: undefined
								}
								action={
									<Link
										className="btn btn-sm btn-primary"
										to={`/upload/review?token=${encodeURIComponent(entry.token)}`}
									>
										Review
									</Link>
								}
							/>
						) : (
							// Already saved or discarded — kept in the row list because the
							// batch is a record of what was scanned, not a worklist (see the
							// loader), but with nothing left to click through to.
							<FileRow
								key={entry.token}
								align="center"
								dimmed
								thumb={
									<FileThumb
										size="md"
										label={fileLabel(entry.filename)}
										dimmed
									/>
								}
								title={entry.filename}
								badges={
									<StatusBadge
										tone={BATCH_OUTCOME_BADGE[entry.displayStatus].tone}
									>
										{BATCH_OUTCOME_BADGE[entry.displayStatus].label}
									</StatusBadge>
								}
							/>
						),
					)}
					{failedResults.map((entry) => (
						<FileRow
							key={`${entry.filename}-${entry.message}`}
							align="center"
							dimmed
							thumb={
								<FileThumb size="md" label={fileLabel(entry.filename)} dimmed />
							}
							title={entry.filename}
							badges={
								<StatusBadge tone="error">
									{entry.fix === "replace"
										? "Couldn't read it"
										: "Didn't go through"}
								</StatusBadge>
							}
							detail={
								entry.fix === "retry"
									? `${entry.message} That scan still counted, so trying again spends another.`
									: entry.message
							}
							action={
								<label
									htmlFor="receipt-files"
									className="btn btn-sm btn-outline"
								>
									{entry.fix === "replace" ? "Replace file" : "Try again"}
								</label>
							}
						/>
					))}
					{skippedResults.map((entry) => (
						<FileRow
							key={entry.hash}
							align="center"
							dimmed
							thumb={
								<FileThumb size="md" label={fileLabel(entry.filename)} dimmed />
							}
							title={entry.filename}
							badges={
								<>
									<StatusBadge tone="neutral">
										{entry.exact ? "Already scanned" : "Looks familiar"}
									</StatusBadge>
									<span className="text-xs text-base-content/70">
										{entry.exact
											? "excluded · no charge"
											: "skipped · no charge"}
									</span>
								</>
							}
							detail={skippedDetail(entry)}
							action={
								<div className="flex flex-col items-end gap-1">
									<button
										type="button"
										className="btn btn-sm btn-outline"
										disabled={isBusy}
										onClick={() => scanAnyway(entry)}
									>
										Scan anyway
									</button>
									<span className="text-xs text-base-content/70">
										spends 1 scan
									</span>
								</div>
							}
						/>
					))}
				</Panel>
			)}

			{pending.length > 0 && (
				<Panel
					tone="warning"
					title={`Unfinished reviews · ${pending.length}`}
					meta="Already extracted — free to pick up"
					divided
				>
					{pending.map((entry) => (
						<FileRow
							key={entry.token}
							align="center"
							mono={false}
							thumb={<FileThumb size="md" />}
							title={`${entry.store} · ${formatCurrency(entry.totalCents, entry.currency)}`}
							detail={`${entry.itemCount} ${entry.itemCount === 1 ? "item" : "items"} · left off ${leftOffAge(entry.createdAt)}${entry.needsReviewCount > 0 ? ` · ${entry.needsReviewCount} need a look` : ""}`}
							action={
								<Link
									className="btn btn-sm btn-outline"
									to={`/upload/review?token=${encodeURIComponent(entry.token)}`}
								>
									Resume
								</Link>
							}
						/>
					))}
				</Panel>
			)}

			{quotaExhausted ? (
				<Panel tone="warning" className="px-6 py-6">
					<div className="flex flex-col gap-5">
						<div>
							<h2 className="text-lg font-semibold tracking-tight">
								Daily limit reached — nothing was spent
							</h2>
							<p className="mt-1.5 max-w-2xl text-sm text-base-content/80">
								You&apos;ve used all {quota.limit} scans for today.{" "}
								{actionData?.quotaExhausted
									? "The batch was refused before any file was uploaded, so your files are untouched and no scan was charged."
									: "New scans are available when the limit resets."}
							</p>
						</div>

						<QuotaFacts
							used={quota.used}
							limit={quota.limit}
							resetLabel={`resets ${quota.resetLabel}`}
							resetSub={`That's ${quota.limit} fresh scans at midnight UTC.`}
							chargedSub="Quota is claimed for a whole batch or not at all."
						/>

						{selected.length > 0 && (
							<div className="flex flex-col gap-3">
								<p className="text-xs text-base-content/70">
									Your {selected.length} selected{" "}
									{selected.length === 1 ? "file is" : "files are"} still here —
									nothing left your computer.
								</p>
								<ul className="divide-y divide-base-200 rounded-box border border-base-300 opacity-70">
									{selected.map((row) => (
										<FileRow
											key={row.key}
											compact
											thumb={
												<FileThumb
													size="sm"
													thumbnailUrl={row.thumbnailUrl}
													objectUrl={row.objectUrl}
													label={fileLabel(row.file.name)}
												/>
											}
											title={row.file.name}
											action={<StatusBadge tone="warning">On hold</StatusBadge>}
										/>
									))}
								</ul>
								<div>
									<button
										type="button"
										className="btn btn-sm btn-ghost"
										onClick={clearAll}
									>
										Clear selection
									</button>
								</div>
							</div>
						)}
					</div>
				</Panel>
			) : (
				<form className="flex flex-col gap-6" onSubmit={handleSubmit}>
					{(clientError || (serverError && !hasResults)) && (
						<div className="alert alert-error">
							<span>{clientError ?? serverError}</span>
						</div>
					)}

					<Dropzone
						variant={
							selected.length > 0 || phase === "submitted" ? "compact" : "hero"
						}
						isDragging={isDragging}
						accept={ACCEPTED_MIME_TYPES.join(",")}
						maxFiles={MAX_BATCH_FILES}
						inputRef={fileInputRef}
						onFilesSelected={handleFilesSelected}
						{...dragProps}
					/>

					{allDuplicates ? (
						<Panel tone="muted" className="px-6 py-6">
							<div className="flex flex-col gap-4">
								<div>
									<h2 className="text-lg font-semibold tracking-tight">
										Nothing to scan here
									</h2>
									<p className="mt-1 max-w-2xl text-sm text-base-content/75">
										All {selected.length} files are already in your library, so
										there&apos;s nothing left to extract. No scans were used and
										your daily limit is untouched.
									</p>
								</div>
								<ul className="divide-y divide-base-200 rounded-box border border-base-300 bg-base-100">
									{selected.map((row) => (
										<FileRow
											key={row.key}
											compact
											dimmed
											thumb={
												<FileThumb
													size="sm"
													thumbnailUrl={row.thumbnailUrl}
													label={fileLabel(row.file.name)}
													dimmed
												/>
											}
											title={row.file.name}
											action={
												<button
													type="button"
													className="btn btn-xs btn-ghost"
													onClick={() => removeRow(row.key)}
												>
													Remove
												</button>
											}
										/>
									))}
								</ul>
								<div className="flex flex-wrap gap-3">
									<label
										htmlFor="receipt-files"
										className="btn btn-primary btn-sm"
									>
										Choose different files
									</label>
									<button
										type="button"
										className="btn btn-sm btn-ghost"
										onClick={clearAll}
									>
										Clear selection
									</button>
								</div>
							</div>
						</Panel>
					) : selected.length > 0 ? (
						<>
							<ul className="divide-y divide-base-200 rounded-box border border-base-300">
								{selected.map((row) => (
									<FileRow
										key={row.key}
										// Centred for the common one- or two-line row; a
										// resumable row carries an extra controls block below
										// the detail line, where a centred thumb would float.
										align={row.status === "resumable" ? "start" : "center"}
										thumb={
											<FileThumb
												size="lg"
												thumbnailUrl={row.thumbnailUrl}
												objectUrl={row.objectUrl}
												label={fileLabel(row.file.name)}
												dimmed={row.status === "duplicate"}
											/>
										}
										dimmed={row.status === "duplicate"}
										title={row.file.name}
										badges={rowBadge(row)}
										detail={rowDetail(row)}
										action={
											<button
												type="button"
												className="btn btn-xs btn-ghost"
												aria-label={`Remove ${row.file.name}`}
												disabled={isBusy}
												onClick={() => removeRow(row.key)}
											>
												Remove
											</button>
										}
									>
										{row.status === "resumable" &&
											(row.startOver ? (
												<>
													<span className="text-xs text-base-content/70">
														Re-extracting — 1 scan.
													</span>
													<button
														type="button"
														className="btn btn-xs btn-ghost"
														disabled={isBusy}
														onClick={() =>
															updateRow(row.key, { startOver: false })
														}
													>
														Keep existing draft
													</button>
												</>
											) : (
												<>
													<Link
														className="btn btn-xs btn-outline"
														to={`/upload/review?token=${encodeURIComponent(row.resumable?.token ?? "")}`}
													>
														Resume review
													</Link>
													<button
														type="button"
														className="btn btn-xs btn-outline"
														disabled={isBusy}
														onClick={() =>
															updateRow(row.key, { startOver: true })
														}
													>
														Start over
													</button>
													<span className="text-xs text-base-content/70">
														Resume picks up where you left off — free. Start
														over spends 1 scan.
													</span>
												</>
											))}
									</FileRow>
								))}
							</ul>

							<BatchFooter
								state={scanState}
								readyCount={readyCount}
								headline={`${readyCount} of ${selected.length} ${
									selected.length === 1 ? "file" : "files"
								} will be scanned`}
								detail={
									footerParts.length > 0
										? footerParts.join(" · ")
										: "Nothing has been scanned yet."
								}
								disabled={isChecking}
								onScan={() => void handleSubmit()}
							/>
						</>
					) : phase === "submitted" ? (
						// The rows just submitted are already gone from `selected` (see
						// `clearSubmittedRows`), and for a single file there is no
						// redirect yet to replace this page with — without this, the
						// wait for an extraction that can take up to a minute looked
						// exactly like the page had reset to empty.
						<BatchFooter
							state="scanning"
							readyCount={0}
							headline={`Scanning ${submittingCount} ${
								submittingCount === 1 ? "receipt" : "receipts"
							}…`}
							detail="This can take up to a minute — hang tight."
							disabled
						/>
					) : null}
				</form>
			)}
		</main>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Upload failed"
			description="Your receipt was not processed and nothing was saved. Please try uploading it again."
			to="/upload"
			label="Back to upload"
		/>
	);
}
