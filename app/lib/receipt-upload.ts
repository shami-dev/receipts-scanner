import { z } from "zod";
import { DETECTABLE_FILE_TYPES, type DetectableFileType } from "./file-type";

/**
 * The contract between the browser and the two endpoints an upload touches.
 *
 * It has to be its own module because both sides need it and neither may
 * import the other: `/api/check-duplicate` and the ingestion path are
 * server-only, and the browser is now a participant in the upload rather than
 * a form that posts a file. Nothing here touches Cloudinary or the database —
 * it is types, limits and the strings both sides show.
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

/** A SHA-256 as `crypto.subtle.digest` renders it: 64 lowercase hex digits. */
export const HashSchema = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * Everything the browser needs to upload one receipt to Cloudinary itself.
 *
 * A schema, not just a type, because the browser reads this back out of a
 * `fetch` response it does not control the shape of — an API change on
 * Cloudinary's side or a server bug should fail loudly here, not surface as
 * "upload succeeded" with a `publicId` that turns out to be `undefined`.
 */
export const ReceiptUploadTicketSchema = z.object({
	/** Where the browser POSTs the file. */
	url: z.string(),
	/** Form fields to send alongside it, signed as a set. */
	fields: z.record(z.string(), z.string()),
	/** The id the stored file must end up at, extension included. */
	publicId: z.string().min(1),
});
export type ReceiptUploadTicket = z.infer<typeof ReceiptUploadTicketSchema>;

/** What the browser sends the pre-flight: a hash, never the bytes. */
export type PreflightRequest = {
	/** SHA-256 of the file, as 64 lowercase hex digits. */
	hash: string;
	/** The type the browser believes it has; the server re-derives it later. */
	fileType: DetectableFileType;
};

export const PreflightResponseSchema = z.object({
	/** The id the file will be stored at, whether or not it is there yet. */
	publicId: z.string().min(1),
	/** True only when a *saved* receipt already came from this file. */
	duplicate: z.boolean(),
	/** Present when a review is already open on this exact file. */
	resumable: z
		.object({ token: z.string().min(1), filename: z.string().min(1) })
		.optional(),
	/**
	 * Present when the file should be uploaded. Absent for a duplicate, and
	 * absent for a resumable file too: its bytes are already in Cloudinary, so
	 * "start over" re-extracts the stored copy rather than sending it again.
	 */
	upload: ReceiptUploadTicketSchema.optional(),
	/**
	 * A small square picture of the file, when one already exists in
	 * Cloudinary — that is, for a file already scanned or already under
	 * review. Absent for a first upload, whose bytes the server has never
	 * seen; the browser renders those from the local `File` instead.
	 *
	 * It is what lets the list show a HEIC, which `URL.createObjectURL`
	 * cannot render outside Safari, and a PDF's first page, which it cannot
	 * render at all.
	 */
	thumbnailUrl: z.string().optional(),
	/** Present alongside `duplicate: true` — which saved receipt this file matched. */
	matchedReceipt: z
		.object({
			store: z.string(),
			transactionDate: z.string(),
			totalPaidCents: z.number().int(),
			currency: z.string(),
		})
		.optional(),
	error: z.string().optional(),
});
export type PreflightResponse = z.infer<typeof PreflightResponseSchema>;

/**
 * One entry of the `/upload` action's form data, JSON-encoded.
 *
 * Carries `hash` + `fileType`, not the `public_id` the pre-flight returned:
 * the action derives the id itself from the session's `userId`, so nothing
 * the client sends can name a path outside that user's own prefix.
 */
export const UploadedFileRefSchema = z.object({
	hash: HashSchema,
	fileType: z.enum(DETECTABLE_FILE_TYPES),
	filename: z.string().min(1).max(255),
	/** Set by "start over": drop the open review and extract the file again. */
	discardPending: z.boolean().optional(),
});
export type UploadedFileRef = z.infer<typeof UploadedFileRefSchema>;

/** What Cloudinary's own upload endpoint answers with, the one field we read. */
export const CloudinaryUploadResponseSchema = z.object({
	public_id: z.string().min(1),
});
