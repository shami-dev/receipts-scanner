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
	useSearchParams,
	useSubmit,
} from "react-router";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Panel } from "~/components/ui/panel";
import { StatusBadge } from "~/components/ui/status-badge";
import { Toast } from "~/components/ui/toast";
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
	type IngestFailureReason,
	ingestReceiptFile,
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
	dismissBatchFailedEntry,
	dismissLastUploadBatch,
	getLastUploadBatch,
	setLastUploadBatch,
} from "~/lib/upload-batch.server";
import { type PendingList, resolveUploadPanels } from "~/lib/upload-panels";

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
		listPendingReceipts(user.id, { request }),
		peekDailyQuota(user.id, "receipt_upload", { request }),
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
				// Indexed before it is filtered: the index is how a row names
				// itself to `dismissBatchFailedEntry` (a failed entry has no token,
				// and a filename is not unique within a batch), so it has to be the
				// position in the stored array, not in what is left after the
				// dismissed ones drop out.
				failed: lastBatchRow.failed
					.map((entry, index) => ({ ...entry, index }))
					.filter((entry) => !entry.dismissed),
				// What the batch actually ran, dismissed rows included — the scans
				// were charged either way, so the counts and the "All N scans
				// counted" line must not shrink when a row is cleared.
				failedCount: lastBatchRow.failed.length,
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

	if (formData.get("intent") === "dismiss-batch-failure") {
		const version = formData.get("version");
		const index = formData.get("index");
		// Both read as non-empty strings before either is used: a missing or
		// blank `index` would otherwise pass through `Number` as 0 and clear
		// the first row.
		if (typeof version === "string" && typeof index === "string" && index) {
			await dismissBatchFailedEntry(user.id, version, Number(index));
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

	// Every slot is claimed in one atomic statement before any extraction
	// starts: a batch that does not fit is refused whole, rather than paying
	// for four files and failing on the fifth with nothing able to refund it.
	const quota = await consumeDailyQuota(user.id, "receipt_upload", {
		count: unique.length,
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
		unique.map(async (ref) => ({
			ref,
			result: await ingestReceiptFile({ ...ref, userId: user.id }),
		})),
	);

	const ok: BatchOkEntry[] = [];
	const failed: BatchFailedEntry[] = [];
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
				reason: result.reason,
			});
		}
	}

	// Nothing worked and there is only one thing to say: say it as an error,
	// so a single failed upload reads exactly as it did before batching. Not a
	// "batch" this page ever showed a panel for, so nothing is persisted here.
	if (ok.length === 0 && failed.length === 1) {
		return actionResult({ error: failed[0].message }, 400);
	}

	await setLastUploadBatch(user.id, { ok, failed });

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

/**
 * What a failed "This batch" row is called.
 *
 * Worded from the failure's own `reason`, not from `fix`: `fix` says only what
 * to offer next, and four unrelated failures all ask for a different file, so
 * picking the words from it told a correctly-read coupon and an already-saved
 * receipt alike that the scanner "couldn't read it".
 */
const BATCH_FAILURE_BADGE: Record<IngestFailureReason, string> = {
	"not-a-receipt": "Not a receipt",
	// The same verdict the pre-flight badges in the selection list, in the same
	// words — this is the copy that reaches ingest anyway (a second tab, a
	// client that ignored the check), where it costs a scan.
	duplicate: "Already scanned",
	"too-large": "Too large",
	unsupported: "Unsupported format",
	transient: "Didn't go through",
};

/**
 * The old `fix`-derived pair, kept for entries persisted before `reason`
 * existed. Those genuinely do not say which failure they were, so they get the
 * wording they were written with rather than a guess.
 */
function failureBadgeLabel(
	entry: Pick<BatchFailedEntry, "reason" | "fix">,
): string {
	if (entry.reason) return BATCH_FAILURE_BADGE[entry.reason];
	return entry.fix === "replace" ? "Couldn't read it" : "Didn't go through";
}

/**
 * "Remove" on one failed row — its own fetcher, so a row being cleared doesn't
 * disable the controls on every other row while the request is in flight.
 *
 * The blob behind a failure is already gone (every `replace` path deletes it
 * on the way out, and a transient failure never stored one), so this clears a
 * listing and nothing else — hence "Remove" rather than "Delete".
 */
function RemoveFailedRow({
	filename,
	version,
	index,
}: {
	filename: string;
	version: string;
	index: number;
}) {
	const fetcher = useFetcher();
	return (
		<fetcher.Form method="post">
			<input type="hidden" name="intent" value="dismiss-batch-failure" />
			<input type="hidden" name="version" value={version} />
			<input type="hidden" name="index" value={index} />
			<button
				type="submit"
				className="btn btn-xs btn-ghost"
				aria-label={`Remove ${filename}`}
				disabled={fetcher.state !== "idle"}
			>
				Remove
			</button>
		</fetcher.Form>
	);
}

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

export default function Upload({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { expired, pending, quota, lastBatch } = loaderData;
	const [searchParams, setSearchParams] = useSearchParams();
	const [isDragging, setIsDragging] = useState(false);
	const [selected, setSelected] = useState<SelectedFile[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
	// Captured into state once rather than read from `expired` on every render:
	// the effect below strips `?expired=1` right back off the URL, and left in
	// place it would reappear on a plain refresh and pin the toast indefinitely.
	// `expired` itself stays untouched above — `resolveUploadPanels` still needs
	// it to pick the right dropzone/panel layout for this load.
	const [showExpiredToast, setShowExpiredToast] = useState(expired);
	// Runs once, off the URL this route mounted with.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (searchParams.has("expired")) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("expired");
					return next;
				},
				{ replace: true },
			);
		}
	}, []);
	// Checking is per row, so it is a row's status rather than a page phase.
	// "uploading" is the browser sending files to Cloudinary — the one stretch
	// React Router can't see. Once the files are handed to the action, the
	// in-flight `navigation` is the source of truth (see `scanning` below).
	const [phase, setPhase] = useState<"idle" | "uploading">("idle");
	// Keys of the rows handed to the in-flight scan. They stay on screen for the
	// whole run — controls disabled, footer on "Scanning…" — rather than being
	// pulled the moment they're submitted, which collapsed the list to a lone
	// footer and made the page jump. Cleared once the scan lands back here (a
	// full success redirects away instead); see the `useLayoutEffect` below.
	const [scanningKeys, setScanningKeys] = useState<readonly string[]>([]);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const navigation = useNavigation();
	const submit = useSubmit();
	// The action this page is running right now — not idle, and it's our scan
	// (`intent`), not some other submission. `navigation.formData` stays set
	// through both "submitting" and the "loading" redirect tail, so this holds
	// for the whole ~minute the scan takes and flips off exactly when React
	// Router says the navigation is done. `submitUpload` flushes the navigation
	// update synchronously, so there's no frame where this reads false again
	// between handing off the files and the action starting.
	const scanning =
		navigation.state !== "idle" &&
		navigation.formData?.get("intent") === "scan";

	const serverError = actionData?.error;
	const okResults = lastBatch?.ok ?? [];
	// The rows still listed; `failedCount` is how many the batch actually had,
	// which is what the counts and the "all scans counted" line are about.
	const failedResults = lastBatch?.failed ?? [];
	const failedCount = lastBatch?.failedCount ?? 0;
	// The rows still worth landing on — the rest were already saved or
	// discarded, so "Start reviewing" must not point at one of those.
	const openOkResults = okResults.filter(
		(entry) => entry.displayStatus === "open",
	);
	// Drafts from an earlier sitting: the ones "This batch" is not already
	// offering a Review link for. Only an *open* batch row can still be in
	// `pending` at all — a saved or discarded one had its `pending_receipts` row
	// deleted on the way out — so those tokens are the whole overlap.
	const batchTokens = new Set(openOkResults.map((entry) => entry.token));
	const pendingOutsideBatch = pending.filter(
		(entry) => !batchTokens.has(entry.token),
	);
	const dismissLastBatch = useFetcher();
	// The loader revalidates after the action, so `quota.remaining` is already
	// fresh here — the flag just distinguishes "you hit the cap on that submit"
	// from a cap that was already spent when the page loaded.
	const quotaExhausted =
		quota.remaining <= 0 || actionData?.quotaExhausted === true;

	// Which sections earn the top of the page, and how loud the dropzone is
	// under them — see `~/lib/upload-panels` for the rules and their reasons.
	// `state !== "idle"` covers the Dismiss POST and the revalidation behind
	// it, which is the whole stretch the panel used to sit through.
	const panels = resolveUploadPanels({
		expired,
		openOkCount: openOkResults.length,
		undismissedFailedCount: failedResults.length,
		dismissing: dismissLastBatch.state !== "idle",
		pendingCount: pending.length,
		pendingOutsideBatchCount: pendingOutsideBatch.length,
		selectedCount: selected.length,
		scanning,
	});
	// `actionData` holds the previous submission's error until the new one
	// lands — nothing clears it in between — so a second identical failure
	// would otherwise look exactly like the first one still sitting there.
	// Re-armed the instant a new submission starts (rather than only on
	// dismiss) so the toast visibly drops out and back in around every retry,
	// same as `clientError` already does by being nulled at the top of
	// `handleSubmit`.
	const [serverErrorDismissed, setServerErrorDismissed] = useState(false);
	useEffect(() => {
		if (navigation.state !== "idle") setServerErrorDismissed(false);
	}, [navigation.state]);
	// A whole-request error is suppressed only while the batch panel is
	// actually up, where it would be saying twice what the rows already say.
	// Gated on `panels.batch` rather than on the batch merely existing,
	// deliberately: a stale, fully-handled batch used to swallow a fresh error
	// about the submit that just failed.
	const showServerError =
		navigation.state === "idle" &&
		serverError != null &&
		!panels.batch &&
		!serverErrorDismissed;
	const activeError = clientError ?? (showServerError ? serverError : null);
	// The rows that panel actually lists, and therefore what its count means.
	// One entry per `PendingList` variant, and `satisfies Record<…>` is what
	// makes that exhaustive: a variant added to the union fails to compile here
	// rather than falling through to an empty panel nobody notices.
	const pendingRows = (
		{
			none: [],
			all: pending,
			"outside-batch": pendingOutsideBatch,
		} satisfies Record<PendingList, typeof pending>
	)[panels.pending];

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

	// Once the scan lands back on this page its outcome is in "This batch"
	// above, so the rows still sitting below are the same files answered
	// twice — drop them. Latched on `scanning` actually having been true so a
	// bare "not scanning yet" (the object URLs are still local, nothing
	// submitted) can't trip it. A full success redirects into the first review
	// and never reaches this. `useLayoutEffect` so the rows are gone in the
	// same paint the "This batch" panel arrives in, not a frame later.
	const scanningKeysRef = useRef<readonly string[]>(scanningKeys);
	scanningKeysRef.current = scanningKeys;
	const scanStarted = useRef(false);
	useLayoutEffect(() => {
		if (scanning) {
			scanStarted.current = true;
			return;
		}
		if (!scanStarted.current) return;
		scanStarted.current = false;
		const done = scanningKeysRef.current;
		setSelected((rows) => {
			for (const row of rows) {
				if (done.includes(row.key) && row.objectUrl) {
					URL.revokeObjectURL(row.objectUrl);
				}
			}
			return rows.filter((row) => !done.includes(row.key));
		});
		setScanningKeys([]);
	}, [scanning]);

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
	 * the receipts weigh.
	 *
	 * `flushSync` so the `navigation` update this triggers lands in the same
	 * commit as the `phase`/`scanningKeys` updates around it, not a
	 * `startTransition` frame later. `scanning` (derived from `navigation`) is
	 * what keeps the Scan button disabled and the footer on "Scanning…"; a
	 * frame where it read false again used to reset the page to empty, and left
	 * a window for a double-click to fire the action twice.
	 *
	 * That the `navigation` update is applied synchronously here relies on the
	 * route tree having no middleware / `getContext` — either adds an `await`
	 * before the "submitting" state is committed (`startNavigation` in React
	 * Router's `router.js`), which would reopen that one-frame gap.
	 *
	 * `intent` marks this as the scan submission so `scanning` can tell it from
	 * any other POST to this route.
	 */
	function submitUpload(refs: UploadedFileRef[]) {
		const submitFormData = new FormData();
		submitFormData.append("intent", "scan");
		for (const ref of refs) {
			submitFormData.append(
				"files",
				JSON.stringify({ ...ref, filename: ref.filename.slice(0, 255) }),
			);
		}
		// `navigation` takes over from here; the Cloudinary-upload phase is done.
		setPhase("idle");
		submit(submitFormData, {
			method: "post",
			encType: "application/x-www-form-urlencoded",
			flushSync: true,
		});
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

	async function handleSubmit(e?: React.SyntheticEvent<HTMLFormElement>) {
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

		// These rows are the server's to report on now — via the redirect a
		// full success triggers, or via "This batch" (scanned, failed) for
		// anything else. They stay on screen until then (see `scanningKeys`) so
		// the list doesn't collapse to a lone footer and jump.
		setScanningKeys(outcomes.map((outcome) => outcome.row.key));
		submitUpload(refs);
	}

	const readyCount = submittableRows(selected).length;
	const isBusy = phase !== "idle" || scanning;
	const isChecking = selected.some((row) => row.status === "checking");

	// Every selected row came back a duplicate: there is nothing to scan, and a
	// disabled Scan button is a dead end — so the footer is replaced by a panel
	// that states the outcome.
	const allDuplicates =
		selected.length > 0 && selected.every((row) => row.status === "duplicate");

	const scanState: "idle" | "uploading" | "scanning" =
		phase === "uploading" ? "uploading" : scanning ? "scanning" : "idle";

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

			{showExpiredToast && (
				<Toast tone="warning" onDismiss={() => setShowExpiredToast(false)}>
					We couldn&apos;t find that review — it may have been completed or
					replaced. Please upload your receipt again.
				</Toast>
			)}

			{activeError && (
				<Toast
					tone="error"
					onDismiss={() => {
						setClientError(null);
						setServerErrorDismissed(true);
					}}
				>
					{activeError}
				</Toast>
			)}

			{/* Needs JS to render at all, so this one stays a plain in-flow alert —
			 * narrowed to its content rather than the old full-width bar, since it
			 * doesn't need to read as a page-wide system notice. */}
			<noscript>
				<div className="alert alert-warning w-fit max-w-full">
					<span>
						Uploading a receipt needs JavaScript: your browser sends the file to
						our image host directly, which is what lets a full-size photo
						through.
					</span>
				</div>
			</noscript>

			{panels.batch && lastBatch && (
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
							{`${okResults.length} scanned · ${failedCount} failed`}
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
								All {okResults.length + failedCount} scans counted ·{" "}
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
							// The stored position, which is unique within the batch —
							// unlike the filename, which two files can share.
							key={entry.index}
							align="center"
							dimmed
							thumb={
								<FileThumb size="md" label={fileLabel(entry.filename)} dimmed />
							}
							title={entry.filename}
							badges={
								<StatusBadge tone="error">
									{failureBadgeLabel(entry)}
								</StatusBadge>
							}
							detail={
								entry.fix === "retry"
									? `${entry.message} That scan still counted, so trying again spends another.`
									: entry.message
							}
							action={
								// Wrapping, not shrinking: two controls in the action slot
								// are wider than a narrow row can give them, and a nowrap
								// flex row would let them spill past the panel edge rather
								// than take a second line.
								<div className="flex flex-wrap items-center justify-end gap-2">
									<label
										htmlFor="receipt-files"
										className="btn btn-sm btn-outline"
									>
										{entry.fix === "replace" ? "Replace file" : "Try again"}
									</label>
									<RemoveFailedRow
										filename={entry.filename}
										version={lastBatch.version}
										index={entry.index}
									/>
								</div>
							}
						/>
					))}
				</Panel>
			)}

			{pendingRows.length > 0 && (
				<Panel
					tone="warning"
					// Counted off the rows on screen, not off `pending`: under a batch
					// panel this lists only the drafts that panel is not already
					// showing, and a count that included the hidden ones would not
					// match what is under it.
					title={`Unfinished reviews · ${pendingRows.length}`}
					meta="Already extracted — free to pick up"
					divided
				>
					{pendingRows.map((entry) => (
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
							<p className="mt-1 max-w-2xl text-sm text-base-content/80">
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
								<ul className="divide-y divide-hairline-soft rounded-box border border-hairline opacity-70">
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
					<Dropzone
						variant={panels.dropzone}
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
								<ul className="divide-y divide-hairline-soft rounded-box border border-hairline bg-base-100">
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
							<ul className="divide-y divide-hairline-soft rounded-box border border-hairline">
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
								headline={
									scanning
										? `Scanning ${scanningKeys.length} ${
												scanningKeys.length === 1 ? "receipt" : "receipts"
											}…`
										: `${readyCount} of ${selected.length} ${
												selected.length === 1 ? "file" : "files"
											} will be scanned`
								}
								detail={
									scanning
										? "This can take up to a minute — hang tight."
										: footerParts.length > 0
											? footerParts.join(" · ")
											: "Nothing has been scanned yet."
								}
								disabled={isChecking}
								onScan={() => void handleSubmit()}
							/>
						</>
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
