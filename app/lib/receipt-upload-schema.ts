import { z } from "zod";
import { DETECTABLE_FILE_TYPES } from "./file-type";

/**
 * The checks on what the browser and the server send each other during an
 * upload and the scan after it.
 *
 * Apart from `receipt-upload.ts` because Zod is most of what they weigh, and
 * nothing needs checking until a file is picked. The browser loads this module
 * at that point (`loadUploadSchemas`); a static import from anything a page
 * draws would put Zod back into every visit.
 */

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
});
export type PreflightResponse = z.infer<typeof PreflightResponseSchema>;

/** What the pre-flight answers when it refuses: a sentence for the row. */
export const PreflightErrorSchema = z.object({ error: z.string().min(1) });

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

/** What `/resources/scan-progress` answers with. */
export const ScanProgressResponseSchema = z.object({
	/** The open review of each asked-about file that has one, by its token. */
	tokens: z.array(z.string()),
});
export type ScanProgressResponse = z.infer<typeof ScanProgressResponseSchema>;
