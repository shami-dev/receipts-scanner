import { Buffer } from "node:buffer";
import {
	deleteReceiptFile,
	fetchReceiptOriginal,
	receiptContentHash,
	receiptFileExists,
	receiptJpegUrl,
	receiptPublicId,
	receiptStoredPublicId,
	storeReceiptPreview,
	uploadReceiptBuffer,
} from "~/lib/cloudinary.server";
import { describeError } from "~/lib/describe-error";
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
	forgetEndedReceipt,
	setPendingReceipt,
} from "~/lib/pending-receipt.server";
import { consumeDailyQuota, dailyLimitMessage } from "~/lib/rate-limit.server";
import { NonPurchaseError } from "~/lib/receipt-purchase-check";
import {
	DUPLICATE_MESSAGE,
	FILE_TOO_LARGE_MESSAGE,
	MAX_FILE_SIZE_BYTES,
} from "~/lib/receipt-upload";
import { findReceiptBySourcePublicId } from "~/lib/receipts.server";
import { displayStoreName } from "~/lib/store-name";

/** Where a pending receipt's row came from — threaded through to the To review list. */
export type ReceiptSource =
	| { kind: "upload" }
	| { kind: "email"; from: string; subject?: string };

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

const UNKNOWN_FILE_MESSAGE = "Couldn't find that file. Try again.";
const UNFETCHED_MESSAGE = "Couldn't read the uploaded file. Try again.";
const CONVERSION_MESSAGE = "Couldn't convert your photo. Try again.";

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
				id: string;
				store: string;
				transactionDate: string;
				totalPaidCents: number;
				currency: string;
			};
	  }
	/** Stored, with a review still open on it. */
	| { kind: "pending"; token: string; filename: string }
	/**
	 * No row references it, and Cloudinary's Admin API could not say whether
	 * a blob is stored (an outage, a rate limit, a credentials problem). Only
	 * `new` and `orphan` are left, and callers treat those two alike, so this
	 * proceeds rather than failing every upload on a check that decides nothing.
	 */
	| { kind: "unverified" };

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
				id: saved.id,
				store: displayStoreName(saved.store.name),
				transactionDate: saved.transactionDate.toISOString(),
				totalPaidCents: saved.totalPaidCents,
				currency: saved.currency,
			},
		};
	}

	try {
		return (await receiptFileExists(publicId))
			? { kind: "orphan" }
			: { kind: "new" };
	} catch (err) {
		console.warn(
			`Cloudinary existence check failed for ${publicId}: ${describeError(err)}`,
		);
		return { kind: "unverified" };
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

/**
 * Why a file failed — what its row is *called*, as against `fix`, which is
 * only what the row *offers*.
 *
 * The two are not the same question, and `fix` cannot stand in for this one:
 * four unrelated failures ask for a different file, so a `"replace"` on its
 * own covered a correctly-read promo slip, a receipt already in the library,
 * an oversized upload and an unreadable one alike. The batch panel worded all
 * four as "Couldn't read it" — which, for the two the scanner read perfectly
 * well, is simply untrue.
 *
 * `"transient"` is everything the user's file is not to blame for: a timeout,
 * a model blip, a storage failure, an upload the server cannot find.
 */
export type IngestFailureReason =
	| "not-a-receipt"
	| "duplicate"
	| "too-large"
	| "unsupported"
	| "transient";

/**
 * The affordance each reason earns: a reason that names the file as the
 * problem asks for a different one, and everything else is worth a second
 * attempt.
 *
 * Derived here rather than passed alongside the reason at each call site, so
 * a result can never carry a reason and a fix that contradict each other.
 */
const FIX_BY_REASON: Record<IngestFailureReason, IngestFix> = {
	"not-a-receipt": "replace",
	duplicate: "replace",
	"too-large": "replace",
	unsupported: "replace",
	transient: "retry",
};

export type IngestResult =
	| { ok: true; token: string; needsReviewCount: number }
	| {
			ok: false;
			message: string;
			status: number;
			reason: IngestFailureReason;
			fix: IngestFix;
	  };

function failed(
	message: string,
	status: number,
	reason: IngestFailureReason = "transient",
): IngestResult {
	return { ok: false, message, status, reason, fix: FIX_BY_REASON[reason] };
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
	"Reading this receipt took too long. Try it on its own.";

const UNREADABLE_MESSAGE = "Couldn't read this receipt. Try again.";

/**
 * The sentences written for the person that reading a file can throw. Anything
 * else comes from a library or the network, in words and status codes nobody
 * should see, so a new message has to be added here to reach the page.
 * `NonPurchaseError` is recognised by its type instead.
 */
const OWN_MESSAGES: ReadonlySet<string> = new Set([
	TIMEOUT_MESSAGE,
	UNREADABLE_MESSAGE,
	"Couldn't read this receipt. Try again, or try a clearer photo.",
	CONVERSION_MESSAGE,
]);

/** `openai.server.ts` words this one around the filename and the currency. */
const CURRENCY_MESSAGE =
	/^".*" is priced in .+\. Only EUR receipts can be added\.$/s;

function isOwnError(err: unknown): err is Error {
	return (
		err instanceof NonPurchaseError ||
		(err instanceof Error &&
			(OWN_MESSAGES.has(err.message) || CURRENCY_MESSAGE.test(err.message)))
	);
}

/**
 * Rejects if `work` has not settled within `ms`.
 *
 * The underlying request is not cancelled — it is left to finish into nothing.
 * That is deliberate: the point is to stop one slow file from deciding the
 * fate of the batch, and an abandoned extraction costs only the credit it was
 * always going to cost.
 */
export async function withTimeout<T>(
	work: Promise<T>,
	ms: number,
	message = TIMEOUT_MESSAGE,
): Promise<T> {
	// `Promise.race` subscribes to `work` either way, so a rejection that
	// arrives after the timeout has already won is still observed here and
	// cannot surface as an unhandled rejection.
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error(message)), ms);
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
export async function ingestReceiptFile({
	hash,
	fileType: declaredFileType,
	filename,
	userId,
	discardPending = false,
	source = { kind: "upload" },
}: {
	hash: string;
	fileType: DetectableFileType;
	filename: string;
	userId: string;
	discardPending?: boolean;
	source?: ReceiptSource;
}): Promise<IngestResult> {
	if (!HASH_PATTERN.test(hash)) {
		return failed(UNKNOWN_FILE_MESSAGE, 400);
	}

	const publicId = receiptStoredPublicId(userId, hash, declaredFileType);

	let verdict: ReceiptFileVerdict;
	try {
		verdict = await classifyReceiptFile(userId, publicId);
	} catch (err) {
		console.error(`Could not classify ${publicId}: ${describeError(err)}`);
		return failed(UNFETCHED_MESSAGE, 502);
	}

	if (verdict.kind === "saved") {
		return failed(DUPLICATE_MESSAGE, 409, "duplicate");
	}
	if (verdict.kind === "new") {
		// The blob the client is pointing at does not exist. Either the upload
		// failed silently or the hash was made up; neither is worth a fetch.
		return failed(UNKNOWN_FILE_MESSAGE, 400);
	}
	if (verdict.kind === "pending") {
		if (!discardPending) {
			// No fresh extraction ran, so this row's own reconciliation result
			// (already stored, visible once the To review list review is opened)
			// isn't in hand here.
			return { ok: true, token: verdict.token, needsReviewCount: 0 };
		}
		// The row goes, the file stays: it is content-addressed, so it is the
		// same file this ingestion is about to read.
		await deletePendingReceipt(verdict.token, userId);
	}

	let data: Buffer;
	try {
		// Discarded a moment ago and now sent again.
		await forgetEndedReceipt(userId, publicId);
		data = await fetchReceiptOriginal(publicId);
	} catch (err) {
		// The one failure worth deleting the blob over: a client that ignored
		// the size cap when it uploaded. Every other fetch failure (a transient
		// 5xx, a network blip) should leave the file for the next attempt to
		// read, not erase it out from under a retry.
		if (err instanceof Error && err.message === FILE_TOO_LARGE_MESSAGE) {
			await deleteReceiptFile(publicId).catch(() => undefined);
			return failed(FILE_TOO_LARGE_MESSAGE, 400, "too-large");
		}
		console.error(`Could not fetch ${publicId}: ${describeError(err)}`);
		return failed(UNFETCHED_MESSAGE, 502);
	}

	// The rule that survived the move: the bytes decide, not the filename — and
	// now not the `fileType` the client declared when it asked for a signature
	// either. A file that lies is deleted rather than left to sit under an id
	// its own content does not produce.
	const fileType = detectFileType(data);
	if (!fileType) {
		await deleteReceiptFile(publicId).catch(() => undefined);
		return failed(NOT_SUPPORTED_MESSAGE, 400, "unsupported");
	}

	// The dedupe identity, checked rather than taken on trust: the id is the
	// SHA-256 of the original bytes plus the format's extension, so one
	// comparison covers both a client that lied about the hash and one that
	// declared the wrong format to get a different extension.
	if (receiptPublicId(data, userId, fileType) !== publicId) {
		await deleteReceiptFile(publicId).catch(() => undefined);
		return failed(
			"That file has changed since it was checked. Try again.",
			400,
		);
	}

	let results: Awaited<ReturnType<typeof extractReceiptFromFile>>;
	try {
		results = await withTimeout(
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
		await deleteReceiptFile(publicId).catch(() => undefined);
		const own = isOwnError(err);
		if (!own) {
			console.error(`Could not read ${publicId}: ${describeError(err)}`);
		}
		const message = own ? err.message : UNREADABLE_MESSAGE;
		// Pass 2 read this as a coupon or information slip, not a purchase, and
		// nothing was paid to say otherwise. The bytes are the problem, so a
		// retry of the same file lands here again — ask for a different one,
		// same as an unreadable or oversized upload. Recognised by type rather
		// than by its message, so the sentence the user reads is free to change
		// without turning this into a "try again" that never can succeed.
		if (err instanceof NonPurchaseError) {
			return failed(message, 400, "not-a-receipt");
		}
		return failed(message, 500);
	}

	try {
		const token = await setPendingReceipt({
			userId,
			filename,
			cloudinaryPublicId: publicId,
			contentType: MIME_TYPE_BY_TYPE[fileType],
			previewUrl: await storeReceiptPreview(data, publicId, fileType),
			extracted: results[0].extracted,
			extractionRecord: results[0].record,
			source: source.kind,
			...(source.kind === "email"
				? { sourceFrom: source.from, sourceSubject: source.subject }
				: {}),
		});
		return {
			ok: true,
			token,
			needsReviewCount:
				results[0].extracted.receipt.reconciliation?.failures.length ?? 0,
		};
	} catch {
		// A duplicate-key failure here means another request ingested this
		// exact file first — same content hash, so the same public id — while
		// this one was mid-extraction. That row's review now owns the blob;
		// returning it instead of deleting the blob is what makes this a
		// resume rather than a race that destroys the winner's file.
		const wonByAnother = await findPendingReceiptByPublicId(userId, publicId);
		if (wonByAnother) {
			return {
				ok: true,
				token: wonByAnother.id,
				needsReviewCount:
					wonByAnother.extracted.receipt.reconciliation?.failures.length ?? 0,
			};
		}
		await deleteReceiptFile(publicId).catch(() => undefined);
		return failed("Couldn't store your receipt. Try again.", 500);
	}
}

/**
 * Turns raw bytes that never passed through a browser into a review — the
 * entry point email intake uses instead of {@link ingestReceiptFile}.
 *
 * The browser path gets a hash and a signed upload ticket from the pre-flight
 * before it ever reaches `ingestReceiptFile`, which is why that function takes
 * `hash` rather than bytes. An email attachment has no pre-flight and no
 * browser to sign anything for, so this does that work first — sniff the
 * type, hash the content, check whether it is already known — and only then
 * uploads the buffer itself and hands off to the same `ingestReceiptFile`
 * that the rest of the pipeline (extraction, preview, `setPendingReceipt`)
 * already runs, so the two intake paths cannot drift apart below this point.
 *
 * Quota is claimed here rather than by the caller, and only once the file is
 * confirmed to be neither already pending nor already saved — unlike the
 * browser batch, there is no pre-flight race to accept the cost of, so a
 * duplicate email attachment costs the user nothing.
 */
export async function ingestReceiptBytes({
	userId,
	bytes,
	filename,
	source,
}: {
	userId: string;
	bytes: Buffer;
	filename: string;
	source: ReceiptSource;
}): Promise<IngestResult> {
	const fileType = detectFileType(bytes);
	if (!fileType) {
		return failed(NOT_SUPPORTED_MESSAGE, 400, "unsupported");
	}

	if (bytes.byteLength > MAX_FILE_SIZE_BYTES) {
		return failed(FILE_TOO_LARGE_MESSAGE, 400, "too-large");
	}

	const hash = receiptContentHash(bytes);
	const publicId = receiptStoredPublicId(userId, hash, fileType);

	let verdict: ReceiptFileVerdict;
	try {
		verdict = await classifyReceiptFile(userId, publicId);
	} catch (err) {
		console.error(`Could not classify ${publicId}: ${describeError(err)}`);
		return failed(UNFETCHED_MESSAGE, 502);
	}

	if (verdict.kind === "saved") {
		return failed(DUPLICATE_MESSAGE, 409, "duplicate");
	}
	if (verdict.kind === "pending") {
		// Same review, same content hash — nothing new to extract, and nothing
		// to charge for a file that was already read.
		return { ok: true, token: verdict.token, needsReviewCount: 0 };
	}

	try {
		// Discarded a moment ago and now forwarded again.
		await forgetEndedReceipt(userId, publicId);
		await uploadReceiptBuffer(publicId, bytes, fileType);
	} catch (err) {
		console.error(`Could not store ${publicId}: ${describeError(err)}`);
		return failed("Couldn't store your receipt. Try again.", 502);
	}

	let quota: Awaited<ReturnType<typeof consumeDailyQuota>>;
	try {
		quota = await consumeDailyQuota(userId, "receipt_upload");
	} catch (err) {
		// Counting fails when the account was deleted while this email was being
		// read. The file just stored would then belong to nobody.
		await deleteReceiptFile(publicId).catch(() => undefined);
		throw err;
	}
	if (!quota.allowed) {
		return failed(dailyLimitMessage(quota, "receipt_upload"), 429);
	}

	return ingestReceiptFile({ hash, fileType, filename, userId, source });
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
		throw new Error(CONVERSION_MESSAGE);
	}
	return {
		filename,
		data: Buffer.from(await converted.arrayBuffer()),
		mimeType: MIME_TYPE_BY_TYPE.jpeg,
	};
}
