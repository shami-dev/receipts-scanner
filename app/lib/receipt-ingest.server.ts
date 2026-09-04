import { Buffer } from "node:buffer";
import {
	deleteReceiptFile,
	fetchReceiptOriginal,
	receiptFileExists,
	receiptJpegUrl,
	receiptPhash,
	receiptPublicId,
	receiptStoredPublicId,
	storeReceiptPreview,
} from "~/lib/cloudinary.server";
import {
	type DetectableFileType,
	detectFileType,
	MIME_TYPE_BY_TYPE,
	NOT_SUPPORTED_MESSAGE,
} from "~/lib/file-type";
import { extractReceiptFromFile } from "~/lib/openai.server";
import {
	deletePendingReceipt,
	findPendingReceiptByPublicId,
	setPendingReceipt,
} from "~/lib/pending-receipt.server";
import {
	NEAR_DUPLICATE_MAX_DISTANCE,
	nearestPhashMatch,
} from "~/lib/perceptual-hash";
import { consumeDailyQuota } from "~/lib/rate-limit.server";
import {
	DUPLICATE_MESSAGE,
	FILE_TOO_LARGE_MESSAGE,
	type UploadedFileRef,
} from "~/lib/receipt-upload";
import {
	findReceiptBySourcePublicId,
	listReceiptPhashes,
	type PossibleDuplicateReceipt,
	type ReceiptPhash,
} from "~/lib/receipts.server";
import {
	clearSkippedUpload,
	recordSkippedUpload,
	sweepExpiredSkippedUploads,
} from "~/lib/skipped-upload.server";

/**
 * Everything that happens to one receipt between "the browser finished
 * uploading it" and "there is a review to open".
 *
 * It is its own module rather than the body of the `/upload` action because
 * the action is about to run several of these at once. Nothing below the
 * ingestion boundary knows the browser did the uploading: `detectFileType`,
 * `extractReceiptFromFile`, the PDF preview copy and `setPendingReceipt` all
 * still receive a `Buffer`.
 */

const UNKNOWN_FILE_MESSAGE =
	"That upload could not be found. Please try again.";

/**
 * What a Cloudinary blob means, once it is no longer true that the server is
 * the only thing that could have written it.
 *
 * The fourth case is the one the browser upload introduces and the reason this
 * cannot stay a boolean: a user who uploads and then closes the tab leaves a
 * file that no row references. Read as a duplicate — which is what "the blob
 * exists" used to mean — that file would report "already uploaded" every time
 * it was offered again, permanently, with nothing in the app able to clear it.
 */
export type ReceiptFileVerdict =
	/** Nothing stored under this id: a first upload. */
	| { kind: "new" }
	/** Stored, but nothing references it — a previous attempt was abandoned. */
	| { kind: "orphan" }
	/** Stored and already turned into a saved receipt. */
	| {
			kind: "saved";
			receipt: {
				store: string;
				transactionDate: string;
				totalPaidCents: number;
				currency: string;
			};
	  }
	/** Stored, with a review still open on it. */
	| { kind: "pending"; token: string; filename: string };

export async function classifyReceiptFile(
	userId: string,
	publicId: string,
): Promise<ReceiptFileVerdict> {
	// Both rows are looked up before Cloudinary is asked anything: a row can
	// only exist because an upload succeeded, so a hit answers the question
	// without spending an Admin API call against the account's rate limit.
	const pending = await findPendingReceiptByPublicId(userId, publicId);
	if (pending) {
		return { kind: "pending", token: pending.id, filename: pending.filename };
	}

	const saved = await findReceiptBySourcePublicId(userId, publicId);
	if (saved) {
		return {
			kind: "saved",
			receipt: {
				store: saved.store.name,
				transactionDate: saved.transactionDate.toISOString(),
				totalPaidCents: saved.totalPaidCents,
				currency: saved.currency,
			},
		};
	}

	return (await receiptFileExists(publicId))
		? { kind: "orphan" }
		: { kind: "new" };
}

/**
 * A saved receipt whose photo `publicId` looks the same as, or close to,
 * `candidates` already lists — the near-duplicate counterpart to
 * `classifyReceiptFile`'s exact-id lookup.
 *
 * Returns `undefined` without touching Cloudinary when there are no
 * candidates at all (a user with nothing saved yet, or nothing with a
 * perceptual hash) — the common case, and the one worth not spending an Admin
 * API call on.
 */
export async function classifyReceiptFileByPhash(
	publicId: string,
	candidates: ReceiptPhash[],
): Promise<ReceiptPhash | undefined> {
	if (candidates.length === 0) return undefined;

	const phash = await receiptPhash(publicId);
	if (!phash) return undefined;

	return nearestPhashMatch(phash, candidates, NEAR_DUPLICATE_MAX_DISTANCE);
}

/**
 * One file a batch submission excluded from scanning because it looks like a
 * receipt already saved.
 *
 * `exact` is `true` when the matched receipt's own source file *is* this
 * upload — a plain re-upload of the same image, not just a visually similar
 * one — which is worth labelling with certainty ("Already scanned") rather
 * than as a guess ("Looks familiar"). Before this check existed, that case
 * still reached `ingestReceiptFile`'s `classifyReceiptFile` and burned a
 * quota slot on its way to the same "already saved" refusal — this is a
 * quota-preserving version of it, not a new outcome.
 */
export type NearDuplicateMatch = {
	ref: UploadedFileRef;
	exact: boolean;
	receipt: PossibleDuplicateReceipt;
};

/**
 * Splits a batch's files into the ones worth scanning and the ones that look
 * like a receipt already saved — before anything is charged.
 *
 * This has to live here, above `ingestReceiptFile`, and be called from the
 * `/upload` action *before* `consumeDailyQuota` claims the batch's slots:
 * `ingestReceiptFile` only runs after that claim (see its own doc comment on
 * why quota isn't charged there), so a check placed inside it can flag a
 * near-duplicate but can never avoid paying for one. This is the one thing
 * `findPossibleDuplicateReceipt`'s review-time warning cannot do either — that
 * one runs after the extraction it would have saved.
 *
 * `forceIngest` on a ref skips its check entirely: the user has already seen
 * this exact match once (as a previous call's `skipped` entry) and chose to
 * scan it anyway. Every other exact-hash check `ingestReceiptFile` runs is
 * untouched by this — a forced file can still turn out to be an exact
 * byte-for-byte duplicate and get refused there as it always has.
 *
 * Never fails the caller: an unexpected error (a Cloudinary hiccup, a database
 * blip) degrades to "scan everything", the same as if nothing had matched.
 * This is an advisory optimisation, and a broken batch upload would be a far
 * worse outcome than an occasional missed near-duplicate.
 *
 * A limitation accepted on purpose: candidates are only *saved* receipts, so
 * two near-identical, unsaved photos picked into the same fresh batch will
 * not catch each other. `findPossibleDuplicateReceipt` has the same
 * narrowness for the same reason — there is nothing to compare against until
 * one of them is saved.
 *
 * A file this excludes keeps its Cloudinary blob deliberately: "Scan anyway"
 * depends on it still being there. Unlike a file that reaches
 * `ingestReceiptFile`, it never becomes a `pending_receipts` row, so it would
 * otherwise never expire — `recordSkippedUpload` (`~/lib/skipped-upload.server`)
 * is what gives it the same 30-day TTL. Only a near (non-exact) match is
 * recorded: an exact match reuses the already-saved receipt's own content-
 * addressed blob rather than uploading a new one, so there is nothing new to
 * track or ever delete out from under that receipt.
 *
 * `ingestReceiptFile` clears that record on every success path once "Scan
 * anyway" (or simply not being flagged next time) actually ingests the file
 * — but that clear is itself best-effort and can race a concurrent skip of
 * the same file, so a record can go stale while the file it named is now a
 * live pending review or receipt. `sweepExpiredSkippedUploads` re-checks for
 * exactly that before it ever deletes a blob, which is what actually keeps
 * this safe rather than the clear calls alone.
 */
export async function partitionByNearDuplicate(
	userId: string,
	refs: UploadedFileRef[],
): Promise<{ toScan: UploadedFileRef[]; skipped: NearDuplicateMatch[] }> {
	try {
		// Runs on every call, not just ones that end up skipping something —
		// the same lazy, on-read cleanup shape as `pending-receipt.server.ts`'s
		// `cleanupExpired`. Its own failure must never turn into "scan
		// everything": swallowed here rather than left to the outer catch.
		await sweepExpiredSkippedUploads(userId).catch(() => {});

		const candidates = await listReceiptPhashes(userId);
		if (candidates.length === 0) {
			return { toScan: refs, skipped: [] };
		}

		// Bounds the Admin API calls below, which cost the user nothing when
		// they succeed and so would otherwise be free to loop. Charged only for
		// the refs that will actually spend one: a `forceIngest` ref never calls
		// `classifyReceiptFileByPhash` at all, and there is nothing to compare
		// against once `candidates` is empty (handled above) — charging for
		// either would bound a call that was never going to happen. A refusal
		// here degrades to scanning everything rather than blocking the
		// upload — this check is a bonus, not a gate the user can be locked
		// out of.
		const toCheck = refs.filter((ref) => !ref.forceIngest);
		if (toCheck.length > 0) {
			const quota = await consumeDailyQuota(userId, "near_duplicate_check", {
				count: toCheck.length,
			});
			if (!quota.allowed) {
				return { toScan: refs, skipped: [] };
			}
		}

		// `Promise.all` over a `.map()` preserves `refs`' order in the result
		// regardless of which check resolves first — load-bearing, since which
		// review opens first and the batch-progress strip both depend on it.
		const checked = await Promise.all(
			refs.map(async (ref) => {
				const publicId = receiptStoredPublicId(userId, ref.hash, ref.fileType);
				const match = ref.forceIngest
					? undefined
					: await classifyReceiptFileByPhash(publicId, candidates);
				return { ref, publicId, match };
			}),
		);

		const toScan = checked.filter((c) => !c.match).map((c) => c.ref);
		const matched = checked.filter(
			(c): c is typeof c & { match: ReceiptPhash } => c.match !== undefined,
		);
		const skipped: NearDuplicateMatch[] = matched.map((c) => ({
			ref: c.ref,
			exact: c.match.sourcePublicId === c.publicId,
			receipt: c.match,
		}));

		// Best-effort, and only for a genuinely new blob — see the doc comment
		// above on why an exact match is excluded. A failure here must not
		// discard an already-computed, already-quota-charged skip result.
		await Promise.all(
			matched
				.filter((c) => c.match.sourcePublicId !== c.publicId)
				.map((c) => recordSkippedUpload(userId, c.publicId).catch(() => {})),
		);

		return { toScan, skipped };
	} catch {
		return { toScan: refs, skipped: [] };
	}
}

/**
 * What a failed file's row should offer as its next move.
 *
 * `"retry"` — the file was fine and something transient went wrong (a timeout, a
 * model blip): the same bytes are worth sending again. `"replace"` — the file
 * itself is the problem (unreadable, too large, already saved): a retry of the
 * same bytes lands in the same place, so the row asks for a different file.
 *
 * The batch-results screen reads this to label the button, instead of printing
 * a flat message and leaving the user to guess which failures are worth a
 * second attempt.
 */
export type IngestFix = "retry" | "replace";

export type IngestResult =
	| { ok: true; token: string; needsReviewCount: number }
	| { ok: false; message: string; status: number; fix: IngestFix };

function failed(
	message: string,
	status: number,
	fix: IngestFix = "retry",
): IngestResult {
	return { ok: false, message, status, fix };
}

/** A SHA-256 as `crypto.subtle.digest` renders it: 64 lowercase hex digits. */
const HASH_PATTERN = /^[0-9a-f]{64}$/;

/**
 * How long one file's extraction may take before it is abandoned.
 *
 * Five of these run at once inside a single 300s function. Without a per-file
 * ceiling, one hung OpenAI request would hold `Promise.all` open until Vercel
 * killed the whole invocation — losing the four extractions that had already
 * succeeded and been paid for. Generous against a 67s p95, but well under the
 * 300s that would take the batch down with it.
 */
const EXTRACTION_TIMEOUT_MS = 120_000;

const TIMEOUT_MESSAGE =
	"Reading this receipt took too long. Please try it on its own.";

/**
 * Rejects if `work` has not settled within `ms`.
 *
 * The underlying request is not cancelled — it is left to finish into nothing.
 * That is deliberate: the point is to stop one slow file from deciding the
 * fate of the batch, and an abandoned extraction costs only the credit it was
 * always going to cost.
 */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
	// `Promise.race` subscribes to `work` either way, so a rejection that
	// arrives after the timeout has already won is still observed here and
	// cannot surface as an unhandled rejection.
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error(TIMEOUT_MESSAGE)), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Reads back the file the browser uploaded and turns it into a review.
 *
 * Takes `hash` and `fileType`, not a `public_id`: the id is derived here from
 * `userId`, so a client can never name a path outside its own prefix (or, via
 * `../`, outside `receipts/` entirely — `startsWith` on a client-supplied id
 * would not have stopped that). This is the same reason the pre-flight signs
 * an upload against a hash instead of an id.
 *
 * The daily quota is *not* charged here. Several of these run at once and the
 * cap is all-or-nothing per batch: the caller claims every slot in one atomic
 * statement before the first extraction starts, so a batch either fits or is
 * refused with nothing spent — rather than paying for four files and failing
 * on the fifth with no way to refund the difference.
 *
 * The cost of claiming up front is that the two outcomes below which spend no
 * OpenAI credit — a file already saved, and a review already open that the
 * user did not ask to redo — are still charged a slot when they are only
 * discovered here. The browser's pre-flight normally keeps both out of the
 * submission entirely; what reaches this point is a race (the same file in two
 * tabs) or a client that ignored the answer. Accepted deliberately: the
 * alternative is a refund path, and "cause a refund" is exactly the shape of
 * the way around a cap.
 *
 * `discardPending` is the "start over" choice: the file has a review open on
 * it and the user asked for a fresh extraction rather than the old draft.
 * Without it, an existing review is returned as-is — re-extracting a file
 * whose review is still open would spend OpenAI credit on an answer the user
 * already has.
 */

/**
 * Deletes a blob this ingest attempt is giving up on, and untracks it from
 * `skipped_uploads` in the same breath.
 *
 * Every one of these failure branches is reachable for a "Scan anyway" retry
 * of a file the near-duplicate check is still tracking — the whole reason
 * that button exists. Deleting the blob without also clearing that record
 * would leave the same kind of stale row `pending-receipt.server.ts`'s
 * `releaseBlob` exists to prevent, just triggered by a failed retry instead
 * of a discard.
 */
async function deleteAndUntrack(userId: string, publicId: string) {
	await deleteReceiptFile(publicId).catch(() => {});
	await clearSkippedUpload(userId, publicId).catch(() => {});
}
export async function ingestReceiptFile({
	hash,
	fileType: declaredFileType,
	filename,
	userId,
	discardPending = false,
}: {
	hash: string;
	fileType: DetectableFileType;
	filename: string;
	userId: string;
	discardPending?: boolean;
}): Promise<IngestResult> {
	if (!HASH_PATTERN.test(hash)) {
		return failed(UNKNOWN_FILE_MESSAGE, 400);
	}

	const publicId = receiptStoredPublicId(userId, hash, declaredFileType);

	let verdict: ReceiptFileVerdict;
	try {
		verdict = await classifyReceiptFile(userId, publicId);
	} catch {
		return failed("Could not read the uploaded file.", 502);
	}

	if (verdict.kind === "saved") {
		return failed(DUPLICATE_MESSAGE, 409, "replace");
	}
	if (verdict.kind === "new") {
		// The blob the client is pointing at does not exist. Either the upload
		// failed silently or the hash was made up; neither is worth a fetch.
		return failed(UNKNOWN_FILE_MESSAGE, 400);
	}
	if (verdict.kind === "pending") {
		if (!discardPending) {
			// No fresh extraction ran, so this row's own reconciliation result
			// (already stored, visible once "Unfinished reviews" is reached)
			// isn't in hand here.
			return { ok: true, token: verdict.token, needsReviewCount: 0 };
		}
		// The row goes, the file stays: it is content-addressed, so it is the
		// same file this ingestion is about to read.
		await deletePendingReceipt(verdict.token, userId);
	}

	let data: Buffer;
	try {
		data = await fetchReceiptOriginal(publicId);
	} catch (err) {
		const message =
			err instanceof Error ? err.message : "Could not read the uploaded file.";
		// The one failure worth deleting the blob over: a client that ignored
		// the size cap when it uploaded. Every other fetch failure (a transient
		// 5xx, a network blip) should leave the file for the next attempt to
		// read, not erase it out from under a retry.
		if (message === FILE_TOO_LARGE_MESSAGE) {
			await deleteAndUntrack(userId, publicId);
			return failed(message, 400, "replace");
		}
		return failed(message, 502);
	}

	// The rule that survived the move: the bytes decide, not the filename — and
	// now not the `fileType` the client declared when it asked for a signature
	// either. A file that lies is deleted rather than left to sit under an id
	// its own content does not produce.
	const fileType = detectFileType(data);
	if (!fileType) {
		await deleteAndUntrack(userId, publicId);
		return failed(NOT_SUPPORTED_MESSAGE, 400, "replace");
	}

	// The dedupe identity, checked rather than taken on trust: the id is the
	// SHA-256 of the original bytes plus the format's extension, so one
	// comparison covers both a client that lied about the hash and one that
	// declared the wrong format to get a different extension.
	if (receiptPublicId(data, userId, fileType) !== publicId) {
		await deleteAndUntrack(userId, publicId);
		return failed(
			"That upload does not match the file it was checked against. Please try again.",
			400,
		);
	}

	let extracted: Awaited<ReturnType<typeof extractReceiptFromFile>>;
	try {
		extracted = await withTimeout(
			extractReceiptFromFile(
				[await modelReadableCopy(data, filename, fileType, publicId)],
				userId,
			),
			EXTRACTION_TIMEOUT_MS,
		);
	} catch (err) {
		// Nothing references this file, so leaving it behind would be an orphan
		// — recoverable, since `classifyReceiptFile` now reads one correctly,
		// but still storage nobody asked for.
		await deleteAndUntrack(userId, publicId);
		const message =
			err instanceof Error ? err.message : "Receipt extraction failed.";
		return failed(message, 500);
	}

	try {
		// Two best-effort reads of the file already in Cloudinary — the review
		// picture, and the perceptual hash that lets a later upload of this same
		// receipt in another format be spotted as a near-duplicate. Inside this
		// try because a `storeReceiptPreview` failure (the PDF path can throw)
		// belongs on the same graceful path as a `setPendingReceipt` failure:
		// clean up the orphaned blob and return, not propagate.
		const [previewUrl, perceptualHash] = await Promise.all([
			storeReceiptPreview(data, publicId, fileType),
			receiptPhash(publicId),
		]);

		const token = await setPendingReceipt({
			userId,
			filename,
			cloudinaryPublicId: publicId,
			contentType: MIME_TYPE_BY_TYPE[fileType],
			previewUrl,
			perceptualHash,
			extracted: extracted[0],
		});
		// This file is now a `pending_receipts` row's blob (or, via "Scan
		// anyway", was never one at all) — either way it is no longer a
		// skipped-upload's to sweep.
		await clearSkippedUpload(userId, publicId).catch(() => {});
		return {
			ok: true,
			token,
			needsReviewCount:
				extracted[0].receipt.reconciliation?.failures.length ?? 0,
		};
	} catch {
		// A duplicate-key failure here means another request ingested this
		// exact file first — same content hash, so the same public id — while
		// this one was mid-extraction. That row's review now owns the blob;
		// returning it instead of deleting the blob is what makes this a
		// resume rather than a race that destroys the winner's file.
		const wonByAnother = await findPendingReceiptByPublicId(userId, publicId);
		if (wonByAnother) {
			await clearSkippedUpload(userId, publicId).catch(() => {});
			return {
				ok: true,
				token: wonByAnother.id,
				needsReviewCount:
					wonByAnother.extracted.receipt.reconciliation?.failures.length ?? 0,
			};
		}
		await deleteAndUntrack(userId, publicId);
		return failed("Could not store your receipt. Please try again.", 500);
	}
}

/**
 * The copy of the file the model reads.
 *
 * Every format but HEIC is read as uploaded. OpenAI's vision API does not
 * decode HEIC, so that one is fetched back as Cloudinary's own full-size JPEG
 * rendering of it rather than adding a HEIC decoder to the app.
 */
async function modelReadableCopy(
	data: Buffer,
	filename: string,
	fileType: DetectableFileType,
	publicId: string,
): Promise<{ filename: string; data: Buffer; mimeType: string }> {
	if (fileType !== "heic") {
		return { filename, data, mimeType: MIME_TYPE_BY_TYPE[fileType] };
	}

	const converted = await fetch(receiptJpegUrl(publicId));
	if (!converted.ok) {
		throw new Error("Could not convert your photo. Please try again.");
	}
	return {
		filename,
		data: Buffer.from(await converted.arrayBuffer()),
		mimeType: MIME_TYPE_BY_TYPE.jpeg,
	};
}
