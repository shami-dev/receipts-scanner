import type { DetectableFileType } from "./file-type";

/**
 * The contract between the browser and the two endpoints an upload touches.
 *
 * It has to be its own module because both sides need it and neither may
 * import the other: `/api/check-duplicate` and the ingestion path are
 * server-only, and the browser is now a participant in the upload rather than
 * a form that posts a file. Nothing here touches Cloudinary or the database —
 * it is types, limits and the strings both sides show. What each side checks
 * the other's data with is in `receipt-upload-schema.ts`.
 */

/**
 * The size ceiling on a single receipt file.
 *
 * It used to live in `upload.tsx` and be enforced on `file.size` inside the
 * action, which worked only while the bytes travelled in our own request body.
 * They no longer do, so the cap is applied twice from here: before the browser
 * spends an upload on a file that is too big, and again on the
 * `Content-Length` of the copy the server fetches back — the one measurement
 * the client cannot choose.
 */
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * How many receipts may be uploaded in one action.
 *
 * Five, because extraction runs concurrently: wall clock is the slowest file
 * rather than the sum, and memory is ~30 MB per in-flight file against 2 GB,
 * so neither the 300s function ceiling nor the lambda binds here. It is a
 * natural handful out of a bag of receipts, and stays under the six concurrent
 * OpenAI streams already proven during the dev shortlist — ten would exceed
 * that and put untested rate-limit behaviour on the critical path.
 *
 * Enforced on both sides: the browser refuses the selection, and the action
 * refuses the submission, since the browser's copy of this number is only a
 * courtesy.
 */
export const MAX_BATCH_FILES = 5;

/**
 * The most attachments one email may turn into reviews.
 *
 * Matches the browser's batch size, and for the same reason: they extract in
 * parallel inside one function, and five 120s-capped extractions is what fits
 * the 300s ceiling that `waitUntil` work still counts against. Lives here, not
 * in the server-only email module, because the To review copy names it.
 */
export const MAX_ATTACHMENTS_PER_EMAIL = MAX_BATCH_FILES;

/** Shown when more than {@link MAX_BATCH_FILES} files are offered at once. */
export const TOO_MANY_FILES_MESSAGE = `You can upload up to ${MAX_BATCH_FILES} receipts at a time.`;

/** Shown when a file exceeds {@link MAX_FILE_SIZE_BYTES}. */
export const FILE_TOO_LARGE_MESSAGE = "File is too large. Keep it under 10 MB.";

/** Shown when the file has already been scanned into a saved receipt. */
export const DUPLICATE_MESSAGE =
	"This receipt was already uploaded. Choose a different file.";

// A hint for the file picker and the client-side check only — the server
// decides on the file's bytes via `detectFileType`. Includes both HEIC MIME
// spellings and the `image/heif` browsers sometimes report for the same files.
export const ACCEPTED_MIME_TYPES = [
	"application/pdf",
	"image/jpeg",
	"image/png",
	"image/heic",
	"image/heif",
];

export const ACCEPTED_EXTENSIONS = [
	".pdf",
	".jpg",
	".jpeg",
	".png",
	".heic",
	".heif",
];

/** What the browser sends the pre-flight: a hash, never the bytes. */
export type PreflightRequest = {
	/** SHA-256 of the file, as 64 lowercase hex digits. */
	hash: string;
	/** The type the browser believes it has; the server re-derives it later. */
	fileType: DetectableFileType;
};
