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
 * How many photos the browser has on their way at once: being uploaded or read.
 * The others wait in line, and one follows as soon as another is done.
 *
 * Each is read in a request of its own, so this isn't about what one server can
 * hold. It is about how many receipts one person has the model read at the same
 * time: six at once is what has been proven to work, and past the limit of the
 * account a read fails and still costs its scan.
 */
export const MAX_AT_ONCE = 5;

/**
 * The most attachments one email may turn into reviews.
 *
 * They extract in parallel inside one function, and five 120s-capped
 * extractions is what fits the 300s ceiling that `waitUntil` work still counts
 * against. Lives here, not in the server-only email module, because the To
 * review copy names it.
 */
export const MAX_ATTACHMENTS_PER_EMAIL = 5;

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
