import {
	type ChangeEvent,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import {
	data,
	Link,
	redirect,
	useFetcher,
	useNavigation,
	useSubmit,
} from "react-router";
import { DemoUpload } from "~/components/demo/demo-upload";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Badge } from "~/components/ui/badge";
import { Panel } from "~/components/ui/panel";
import { Toast } from "~/components/ui/toast";
import { BatchFooter } from "~/components/upload/batch-footer";
import { Dropzone } from "~/components/upload/dropzone";
import { FileRow } from "~/components/upload/file-row";
import { FileThumb } from "~/components/upload/file-thumb";
import { QuotaFacts, scansLeftLabel } from "~/components/upload/quota";
import { useIsDemo } from "~/hooks/use-is-demo";
import { useScanProgress } from "~/hooks/use-scan-progress";
import {
	preflightReceipt,
	readReceiptFile,
	uploadErrorMessage,
	uploadToCloudinary,
} from "~/lib/cloudinary-upload.client";
import { userContext } from "~/lib/context";
import {
	type DETECTABLE_FILE_TYPES,
	NOT_SUPPORTED_MESSAGE,
} from "~/lib/file-type";
import { readFormData } from "~/lib/form-data.server";
import { describeCount, formatCurrency, formatDate } from "~/lib/format";
import {
	countPickedFiles,
	onPickedFiles,
	takePickedFiles,
} from "~/lib/picked-files";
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
	TOO_MANY_FILES_MESSAGE,
} from "~/lib/receipt-upload";
import {
	type ReceiptUploadTicket,
	type UploadedFileRef,
	UploadedFileRefSchema,
} from "~/lib/receipt-upload-schema";
import {
	forgetUploadFiles,
	loadUploadFiles,
	markUploadFilesSent,
	saveUploadFiles,
	settleSentUploadFiles,
} from "~/lib/saved-upload-files";
import type { ScanProgressFile } from "~/lib/scan-progress";
import { toastWords } from "~/lib/toast-words";
import {
	type BatchFailedEntry,
	type BatchOkEntry,
	dismissBatchFailedEntry,
	dismissLastUploadBatch,
	getLastUploadBatch,
	setLastUploadBatch,
} from "~/lib/upload-batch.server";

import type { Route } from "./+types/upload";

/**
 * The action's non-redirect outcomes, typed once so callers need no cast.
 *
 * `error` is a whole-request failure — nothing was uploaded. The batch's
 * failures are not part of this — they are persisted
 * (`~/lib/upload-batch.server`) and read back through the loader, which React
 * Router already revalidates after every action on this page. What scanned
 * went to the To review list, so all that comes back of it is the count for the toast.
 */
type UploadActionData = {
	error?: string;
	/** The daily cap refused the batch — the quota panel, not an alert. */
	quotaExhausted?: boolean;
	/** A partial success: this many scanned and are waiting in the To review list. */
	scannedCount?: number;
	/** Client-only: the scan's answer never arrived (see `clientAction`). */
	scanResultUnknown?: boolean;
};

function actionResult(body: UploadActionData, status: number) {
	return data(body, { status });
}

export function meta() {
	return [{ title: "Upload · Receipts Scanner" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);

	// Independent reads, run concurrently rather than two round trips in a row.
	const [snapshot, lastBatchRow] = await Promise.all([
		peekDailyQuota(user.id, "receipt_upload", { request }),
		// Persisted so a batch's failures survive a reload. Its successes are
		// not read here at all — they are reviews, and reviews live in the To review list.
		getLastUploadBatch(user.id),
	]);

	const quota = {
		used: snapshot.used,
		remaining: snapshot.remaining,
		limit: snapshot.limit,
		resetLabel: quotaResetLabel(snapshot.resetAt),
	};

	// Indexed before it is filtered: the index is how a row names itself to
	// `dismissBatchFailedEntry` (a failed entry has no token, and a filename is
	// not unique within a batch), so it has to be the position in the stored
	// array, not in what is left after the dismissed ones drop out.
	const failed = (lastBatchRow?.failed ?? [])
		.map((entry, index) => ({ ...entry, index }))
		.filter((entry) => !entry.dismissed);
	const failedBatch =
		lastBatchRow && failed.length > 0
			? { version: lastBatchRow.version, failed }
			: null;

	return {
		// Whose picked files this browser is keeping — see `saved-upload-files`.
		userId: user.id,
		quota,
		failedBatch,
	};
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = context.get(userContext);

	const formData = await readFormData(request);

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
		return actionResult({ error: "Choose a receipt to upload." }, 400);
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
		return actionResult({ error: "Choose a receipt to upload." }, 400);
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
		// done. Saving it moves on through the To review list, which holds the rest.
		//
		// "First" is the first file submitted, which is not necessarily the one
		// the review page will call "Receipt 1 of 5": that ordering is the
		// To review's, by row creation, and the rows are created as concurrent
		// extractions finish. Only the label is affected — every review in the
		// batch is reachable either way.
		return redirect(
			`/to-review/receipt?token=${encodeURIComponent(ok[0].token)}`,
		);
	}

	// A partial failure stays here, where the failures can be replaced or
	// retried; what did scan is announced and waits in the To review list.
	return actionResult({ scannedCount: ok.length }, 200);
}

/**
 * A scan is one long request — up to a minute for a full batch — and the
 * server finishes it whether or not the browser is still listening. iOS Safari
 * drops an in-flight request when the user switches apps, so the page used to
 * land on the error boundary saying nothing was saved while every receipt sat
 * in To review.
 *
 * The browser can't tell a dropped connection from the server failing midway,
 * and in both cases some receipts may already be in To review. So any failure
 * that isn't the server's own answer — a redirect or a thrown `data()`, neither
 * of which is an `Error` — becomes "result unknown, look in To review" instead
 * of a claim about what was saved. Scoped to the scan: the dismiss fetchers
 * keep their usual error handling.
 */
export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	// Read from a clone up front: `serverAction` sends the original's body.
	const intent = (await request.clone().formData()).get("intent");
	try {
		const result = await serverAction();
		if (intent === "scan") {
			void settleSentUploadFiles(result?.quotaExhausted === true);
		}
		return result;
	} catch (error) {
		// A full success redirects into the first review. Any other redirect is
		// the auth check's, for a session that ended: nothing was read, so the
		// files wait for the next sign-in. No answer at all leaves them marked as
		// sent, so any that were never read can come back later.
		if (intent === "scan" && error instanceof Response) {
			const scanned = error.headers.get("Location")?.startsWith("/to-review");
			void settleSentUploadFiles(!scanned);
		}
		// A navigation away aborts the request; the router drops its result.
		if (request.signal.aborted) throw error;
		if (intent !== "scan" || !(error instanceof Error)) throw error;
		const result: UploadActionData = { scanResultUnknown: true };
		return result;
	}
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

/** A file's row before its pre-flight, with a picture where one can be drawn. */
function uncheckedRow(key: string, file: File): SelectedFile {
	return {
		key,
		file,
		objectUrl: LOCALLY_RENDERABLE.includes(file.type)
			? URL.createObjectURL(file)
			: null,
		status: "checking",
	};
}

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
 * What a row in the "Couldn't scan" panel is called.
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
	duplicate: "Already saved",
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

/** The badge and copy a selected row shows for each pre-flight verdict. */
function rowBadge(row: SelectedFile) {
	switch (row.status) {
		case "checking":
			return (
				<Badge
					tone="neutral"
					icon={<span className="loading loading-spinner loading-xs" />}
				>
					Checking…
				</Badge>
			);
		case "ready":
			return <Badge tone="info">Ready to scan</Badge>;
		case "duplicate":
			return (
				<>
					<Badge tone="neutral">Already saved</Badge>
					<span className="text-xs text-base-content/70">
						excluded · no charge
					</span>
				</>
			);
		case "error":
			return <Badge tone="danger">Can&apos;t scan</Badge>;
		case "resumable":
			return row.startOver ? (
				<Badge tone="info">Will scan again</Badge>
			) : (
				<Badge tone="warning">Already in To review</Badge>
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
			return "Scanned earlier and waiting for your review.";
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

/** One array for "nothing to follow", so `useScanProgress` sees no change. */
const NO_FILES: readonly ScanProgressFile[] = [];

export default function Upload({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	return useIsDemo() ? (
		<DemoUpload dailyScans={loaderData.quota.limit} />
	) : (
		<UploadForm loaderData={loaderData} actionData={actionData} />
	);
}

function UploadForm({
	loaderData,
	actionData,
}: Pick<Route.ComponentProps, "loaderData" | "actionData">) {
	const { userId, quota, failedBatch } = loaderData;
	const [isDragging, setIsDragging] = useState(false);
	const [selected, setSelected] = useState<SelectedFile[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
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
	// The receipts in that scan, as the running count asks about them. Two rows
	// with the same bytes are one receipt to the server, so they are one here.
	const [countedFiles, setCountedFiles] = useState(NO_FILES);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	// The page was reloaded, or left, while a scan was running, so nothing here
	// will hear how it ended.
	const [leftMidScan, setLeftMidScan] = useState(false);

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

	// Not followed for a single receipt, where "0 of 1" would say nothing.
	const scannedSoFar = useScanProgress(
		scanning && countedFiles.length > 1 ? countedFiles : NO_FILES,
	);

	const serverError = actionData?.error;
	const dismissLastBatch = useFetcher();
	// The loader revalidates after the action, so `quota.remaining` is already
	// fresh here — the flag just distinguishes "you hit the cap on that submit"
	// from a cap that was already spent when the page loaded.
	const quotaExhausted =
		quota.remaining <= 0 || actionData?.quotaExhausted === true;

	// Hidden the moment the whole-panel Dismiss is pressed rather than after the
	// POST, the DB write and the revalidation it takes for `failedBatch` to come
	// back null: the panel used to sit there for that whole round trip and then
	// vanish, reflowing the page under the cursor.
	const showFailures =
		failedBatch !== null && dismissLastBatch.state === "idle";

	// The hero dropzone is the landing screen's one affordance. Under anything
	// else it is a second, louder copy of "add more" — so the failure panel,
	// a selection or an in-flight scan all drop it to the compact strip.
	const dropzoneVariant =
		showFailures || selected.length > 0 || scanning ? "compact" : "hero";

	// `actionData` holds the previous submission's result until the new one
	// lands — nothing clears it in between — so a second identical failure
	// would otherwise look exactly like the first one still sitting there.
	// Re-armed the instant a new submission starts (rather than only on
	// dismiss) so the toast visibly drops out and back in around every retry,
	// same as `clientError` already does by being nulled at the top of
	// `handleSubmit`. The partial-success toast is re-armed the same way.
	const [serverErrorDismissed, setServerErrorDismissed] = useState(false);
	const [scannedToastDismissed, setScannedToastDismissed] = useState(false);
	const [resultUnknownDismissed, setResultUnknownDismissed] = useState(false);
	useEffect(() => {
		if (navigation.state !== "idle") {
			setServerErrorDismissed(false);
			setScannedToastDismissed(false);
			setResultUnknownDismissed(false);
		}
	}, [navigation.state]);
	const showServerError =
		navigation.state === "idle" && serverError != null && !serverErrorDismissed;
	const activeError = clientError ?? (showServerError ? serverError : null);
	const scannedCount = actionData?.scannedCount ?? 0;
	const showScannedToast =
		navigation.state === "idle" && scannedCount > 0 && !scannedToastDismissed;
	// Set by `clientAction` when the scan's answer never arrived.
	const showResultUnknown =
		navigation.state === "idle" &&
		actionData?.scanResultUnknown === true &&
		!resultUnknownDismissed;

	// An object URL is a document-lifetime reference to the file's bytes, so
	// the rows that own one have to give it back. Removing a row revokes its
	// own; this covers the rest when the page goes away.
	//
	// The rows are read through a ref rather than the effect's dependencies:
	// depending on `selected` would run the cleanup on every list change and
	// revoke URLs that are still on screen.
	const selectedRef = useRef<SelectedFile[]>(selected);
	selectedRef.current = selected;
	const mountedRef = useRef(false);
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			for (const row of selectedRef.current) {
				if (row.objectUrl) URL.revokeObjectURL(row.objectUrl);
			}
		};
	}, []);

	// Once the scan lands back on this page its outcome is on screen — failures
	// in "Couldn't scan" above, the rest announced as sent to the To review list — so
	// the rows still sitting below are the same files answered twice — drop
	// them. Latched on `scanning` actually having been true so a
	// bare "not scanning yet" (the object URLs are still local, nothing
	// submitted) can't trip it. A full success redirects into the first review
	// and never reaches this. `useLayoutEffect` so the rows are gone in the
	// same paint the "Couldn't scan" panel arrives in, not a frame later.
	const scanningKeysRef = useRef<readonly string[]>(scanningKeys);
	scanningKeysRef.current = scanningKeys;
	const scanStarted = useRef(false);
	const refusedForQuota = actionData?.quotaExhausted === true;
	useLayoutEffect(() => {
		if (scanning) {
			scanStarted.current = true;
			return;
		}
		if (!scanStarted.current) return;
		scanStarted.current = false;
		const done = scanningKeysRef.current;
		setScanningKeys([]);
		if (refusedForQuota) {
			// The daily limit turned the whole batch away unread, so the files
			// are still the user's to scan: they stay listed, on hold.
			return;
		}
		setSelected((rows) => {
			for (const row of rows) {
				if (done.includes(row.key) && row.objectUrl) {
					URL.revokeObjectURL(row.objectUrl);
				}
			}
			return rows.filter((row) => !done.includes(row.key));
		});
	}, [scanning, refusedForQuota]);

	function updateRow(key: string, patch: Partial<SelectedFile>) {
		setSelected((rows) =>
			rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
		);
	}

	function removeRow(key: string) {
		void forgetUploadFiles([key]);
		setSelected((rows) => {
			const row = rows.find((candidate) => candidate.key === key);
			if (row?.objectUrl) URL.revokeObjectURL(row.objectUrl);
			return rows.filter((candidate) => candidate.key !== key);
		});
		setClientError(null);
	}

	function clearAll() {
		void forgetUploadFiles(selected.map((row) => row.key));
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
				void forgetUploadFiles([row.key]);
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
				// Already saved, so there is nothing a reload could lose.
				void forgetUploadFiles([row.key]);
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
				// already stored — which is also why a reload has nothing to
				// bring back: the receipt is waiting in To review.
				void forgetUploadFiles([row.key]);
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
					message: "Couldn't check this receipt. Try again.",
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
				message: uploadErrorMessage(
					err,
					"Couldn't check this receipt. Try again.",
				),
			});
		}
	}

	// Bring back what was picked before a reload. After mount, since only the
	// browser has it; each file is checked again, as its earlier answer (and
	// the upload ticket that came with it) may be out of date.
	const [restored, setRestored] = useState(false);
	const checkRowRef = useRef(checkRow);
	checkRowRef.current = checkRow;
	useEffect(() => {
		let cancelled = false;
		void loadUploadFiles(userId).then(({ files, scanRunning }) => {
			if (cancelled) return;
			setRestored(true);
			if (scanRunning) setLeftMidScan(true);
			const room = MAX_BATCH_FILES - selectedRef.current.length;
			const restored = files
				.slice(0, Math.max(0, room))
				.map(({ key, file }) => uncheckedRow(key, file));
			if (restored.length === 0) return;
			setSelected((rows) => [...restored, ...rows]);
			for (const row of restored) void checkRowRef.current(row);
		});
		return () => {
			cancelled = true;
		};
	}, [userId]);

	function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
		const picked = Array.from(e.currentTarget.files ?? []);
		// The input is cleared either way: it is a picker, not the source of
		// truth, and leaving a value there would stop the same file being
		// picked again after it was removed from the list.
		e.currentTarget.value = "";
		addFiles(picked);
	}

	function addFiles(picked: readonly File[]) {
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
				rejection = "Only PDF, JPEG, PNG or HEIC files are allowed.";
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

			accepted.push(
				uncheckedRow(
					`${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
					file,
				),
			);
		}

		if (rejection) setClientError(rejection);
		if (accepted.length === 0) return;

		setSelected((rows) => [...rows, ...accepted]);
		void saveUploadFiles(userId, accepted);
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
	 * That the `navigation` update is applied synchronously here relies on
	 * there being no `<HydratedRouter getContext>` (the app has no
	 * `entry.client.tsx`): in React Router's `router.js` `startNavigation`,
	 * awaiting it is the only thing before the "submitting" state is committed,
	 * and it would reopen that one-frame gap. Route middleware (the app
	 * layout's auth check) is safe — server and client middleware both run
	 * later, inside `callDataStrategy`.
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
					? "Choose a receipt to upload."
					: "None of the selected files are ready to scan.",
			);
			return;
		}

		setPhase("uploading");
		const startedOn = window.location.pathname;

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
						message: uploadErrorMessage(
							err,
							"Couldn't upload this file. Try again.",
						),
					};
				}
			}),
		);

		// The user left Upload while the files were being sent. Submitting now
		// would post the scan to whatever page they are on, so nothing is
		// scanned; the files are still stored and wait for the next visit. The
		// address is checked too: it changes just before this page unmounts.
		if (!mountedRef.current || window.location.pathname !== startedOn) return;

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
		// full success triggers, or via "Couldn't scan" and the To review list toast for
		// anything else. They stay on screen until then (see `scanningKeys`) so
		// the list doesn't collapse to a lone footer and jump.
		const sentKeys = outcomes.map((outcome) => outcome.row.key);
		setScanningKeys(sentKeys);
		const uniqueRows = [
			...new Map(rows.map((row) => [row.hash, row])).values(),
		];
		setCountedFiles(
			uniqueRows.map((row) => ({
				hash: row.hash,
				replacesToken: row.startOver ? row.resumable?.token : undefined,
			})),
		);
		// The server finishes a scan whether or not the page is still here, so a
		// reload must not offer to spend a second one on these right away.
		void markUploadFilesSent(sentKeys);
		submitUpload(refs);
	}

	const readyCount = submittableRows(selected).length;
	const isBusy = phase !== "idle" || scanning;

	// Files picked in the menu, here or on the page before this one. Taken once
	// what was kept from last time is back in the list, so both count towards
	// the limit, and not while a batch is on its way.
	const pickedCount = useSyncExternalStore(
		onPickedFiles,
		countPickedFiles,
		() => 0,
	);
	const addFilesRef = useRef(addFiles);
	addFilesRef.current = addFiles;
	useEffect(() => {
		if (pickedCount > 0 && restored && !isBusy) {
			addFilesRef.current(takePickedFiles());
		}
	}, [pickedCount, restored, isBusy]);
	const isFull = selected.length >= MAX_BATCH_FILES;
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
		footerParts.push(`${excludedCount} already saved, excluded`);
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

			{showScannedToast && (
				<Toast
					picture="scanned"
					title={`${describeCount(scannedCount, "receipt")} scanned`}
					action={{ label: "Review", to: "/to-review" }}
					onDismiss={() => setScannedToastDismissed(true)}
				/>
			)}

			{leftMidScan && (
				<Toast
					tone="warning"
					picture="unsure"
					title="You left during a scan"
					text="Any receipts we read will be in To review in about a minute."
					action={{ label: "Open To review", to: "/to-review" }}
					onDismiss={() => setLeftMidScan(false)}
				/>
			)}

			{showResultUnknown && (
				<Toast
					tone="warning"
					picture="unsure"
					title="Couldn't confirm the scan"
					text="Check To review before you scan them again."
					action={{ label: "Open To review", to: "/to-review" }}
					onDismiss={() => setResultUnknownDismissed(true)}
				/>
			)}

			{activeError && (
				<Toast
					tone="error"
					picture="torn"
					{...toastWords(activeError)}
					onDismiss={() => {
						setClientError(null);
						setServerErrorDismissed(true);
					}}
				/>
			)}

			{/* Needs JS to render at all, so this one stays a plain in-flow alert —
			 * narrowed to its content rather than the old full-width bar, since it
			 * doesn't need to read as a page-wide system notice. */}
			<noscript>
				<div className="alert alert-soft alert-warning w-fit max-w-full">
					<span>
						Uploading a receipt needs JavaScript: your browser sends the file
						directly, so a full-size photo can get through.
					</span>
				</div>
			</noscript>

			{showFailures && failedBatch && (
				<Panel
					tone="neutral"
					title={`Couldn't scan · ${failedBatch.failed.length}`}
					meta={
						<dismissLastBatch.Form method="post">
							<input type="hidden" name="intent" value="dismiss-last-batch" />
							<input type="hidden" name="version" value={failedBatch.version} />
							<button
								type="submit"
								className="link link-hover text-xs text-base-content/70"
							>
								Dismiss all
							</button>
						</dismissLastBatch.Form>
					}
					divided
					footer={
						<p className="text-xs text-base-content/70">
							Failed scans still count towards today&apos;s limit ·{" "}
							<span className="font-mono">
								{scansLeftLabel(quota.remaining, quota.limit)}
							</span>
						</p>
					}
				>
					{failedBatch.failed.map((entry) => (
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
							badges={<Badge tone="danger">{failureBadgeLabel(entry)}</Badge>}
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
										// It opens the dropzone's picker, so it goes off with it —
										// and once the limit is spent there is no picker at all.
										className={`btn btn-sm btn-outline ${isBusy || isFull || quotaExhausted ? "btn-disabled" : ""}`}
									>
										{entry.fix === "replace" ? "Replace file" : "Try again"}
									</label>
									<RemoveFailedRow
										filename={entry.filename}
										version={failedBatch.version}
										index={entry.index}
									/>
								</div>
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
							chargedSub="Scans are claimed for a whole batch or not at all."
						/>

						{selected.length > 0 && (
							<div className="flex flex-col gap-3">
								<p className="text-xs text-base-content/70">
									Your {selected.length} selected{" "}
									{selected.length === 1 ? "file is" : "files are"} still here —
									nothing was uploaded.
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
											action={<Badge tone="warning">On hold</Badge>}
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
						variant={dropzoneVariant}
						isDragging={isDragging}
						accept={ACCEPTED_MIME_TYPES.join(",")}
						maxFiles={MAX_BATCH_FILES}
						inputRef={fileInputRef}
						onFilesSelected={handleFilesSelected}
						disabled={isBusy}
						isFull={isFull}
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
										there&apos;s nothing left to read. No scans were used and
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
									{/* With the list full the picker is off, so clearing
									 * it is the only way on. */}
									{!isFull && (
										<label
											htmlFor="receipt-files"
											className="btn btn-primary btn-sm"
										>
											Choose different files
										</label>
									)}
									<button
										type="button"
										className={`btn btn-sm ${isFull ? "btn-primary" : "btn-ghost"}`}
										onClick={clearAll}
									>
										Clear selection
									</button>
								</div>
							</div>
						</Panel>
					) : selected.length > 0 ? (
						<Panel
							title="Ready to scan"
							meta={describeCount(selected.length, "file")}
							divided
							footer={
								<BatchFooter
									state={scanState}
									readyCount={readyCount}
									headline={
										scanning
											? `Scanning ${countedFiles.length} ${
													countedFiles.length === 1 ? "receipt" : "receipts"
												}…`
											: `${readyCount} of ${selected.length} ${
													selected.length === 1 ? "file" : "files"
												} will be scanned`
									}
									detail={
										scanning
											? countedFiles.length > 1
												? `${scannedSoFar} of ${countedFiles.length} scanned · this can take up to a minute`
												: "This can take up to a minute."
											: footerParts.length > 0
												? footerParts.join(" · ")
												: "Nothing has been scanned yet."
									}
									disabled={isChecking}
									onScan={() => void handleSubmit()}
								/>
							}
						>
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
													Reading again — 1 scan.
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
													to={`/to-review/receipt?token=${encodeURIComponent(row.resumable?.token ?? "")}`}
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
													Resume picks up where you left off — free. Start over
													spends 1 scan.
												</span>
											</>
										))}
								</FileRow>
							))}
						</Panel>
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
			title="Couldn't load Upload"
			description="Receipts you've already scanned are safe in To review. Try again in a moment."
			to="/upload"
			label="Back to Upload"
		/>
	);
}
