/**
 * File-type sniffing by magic bytes.
 *
 * The upload route used to accept a file on `file.type` and the filename
 * extension alone. Both are client-controlled — a browser sends whatever MIME
 * type it infers, and `curl` sends whatever it is told — so a renamed `.txt`
 * reached OpenAI and Cloudinary. The bytes are the only part of an upload the
 * client cannot lie about.
 *
 * Started as PDF-only (the app's only accepted format); the bench's prep
 * layer needs to tell HEIC phone photos and PNG app-share screenshots apart
 * from PDFs too, so the sniffing generalized here. The app still only
 * accepts PDF today — `isPdf` is unchanged — this just gives the bench (and
 * the app's later multi-format upload) a shared, dependency-free place to
 * read from.
 *
 * Pure and dependency-free (`Uint8Array`, not `Buffer`) so it can be unit
 * tested without a server environment.
 */

/** `%PDF-`, the header every PDF starts with (ISO 32000-1 §7.5.2). */
const PDF_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d];

/**
 * How far into the file the header may sit.
 *
 * The specification puts it at byte 0, but readers have always tolerated
 * leading junk — a stray BOM or mail-transfer preamble — and files in the wild
 * rely on that. Adobe's own limit is 1 KB; matching it keeps real receipts
 * working while still rejecting a file that merely mentions `%PDF-` somewhere
 * in its body.
 */
const MAX_HEADER_OFFSET = 1024;

/** True when `data` begins (or nearly begins) with the PDF header. */
export function isPdf(data: Uint8Array): boolean {
	const lastStart = Math.min(
		MAX_HEADER_OFFSET,
		data.length - PDF_HEADER.length,
	);
	for (let start = 0; start <= lastStart; start++) {
		let matched = true;
		for (let i = 0; i < PDF_HEADER.length; i++) {
			if (data[start + i] !== PDF_HEADER[i]) {
				matched = false;
				break;
			}
		}
		if (matched) return true;
	}
	return false;
}

/** Shown to the user when a file fails {@link isPdf}. */
export const NOT_A_PDF_MESSAGE =
	"That file is not a PDF. Please upload a real PDF receipt.";

/** The only content type {@link isPdf} accepts. */
export const PDF_CONTENT_TYPE = "application/pdf";

/** JFIF/Exif JPEG always starts with the SOI + APP marker pair. */
const JPEG_HEADER = [0xff, 0xd8, 0xff];

/** True when `data` begins with the JPEG start-of-image marker. */
export function isJpeg(data: Uint8Array): boolean {
	return JPEG_HEADER.every((byte, i) => data[i] === byte);
}

/** The 8-byte PNG signature (ISO/IEC 15948, §5.2) — not partly tolerant like PDF's, since PNG has no reason to carry a preamble here. */
const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** True when `data` begins with the PNG signature. */
export function isPng(data: Uint8Array): boolean {
	return PNG_HEADER.every((byte, i) => data[i] === byte);
}

/**
 * HEIC/HEIF is an ISOBMFF container: a 4-byte box size, then the ASCII box
 * type `ftyp`, then a 4-byte major brand. iPhones write `heic` (single
 * image) or `heix` (10-bit); `mif1`/`msf1` cover other HEIF variants seen in
 * the wild. There is no fixed-offset "header" the way PDF/JPEG/PNG have one
 * — the box size varies — but the brand always sits at byte offset 8.
 */
const FTYP_BOX_TYPE = [0x66, 0x74, 0x79, 0x70]; // "ftyp"
const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "mif1", "msf1"];

/** True when `data` is an ISOBMFF file whose major brand is a HEIC/HEIF variant. */
export function isHeic(data: Uint8Array): boolean {
	if (data.length < 12) return false;
	if (!FTYP_BOX_TYPE.every((byte, i) => data[4 + i] === byte)) return false;
	const brand = new TextDecoder().decode(data.subarray(8, 12));
	return HEIC_BRANDS.includes(brand);
}

export const DETECTABLE_FILE_TYPES = ["pdf", "jpeg", "png", "heic"] as const;
export type DetectableFileType = (typeof DETECTABLE_FILE_TYPES)[number];

/** Sniffs `data` against every known magic-byte signature; `null` when none match. */
export function detectFileType(data: Uint8Array): DetectableFileType | null {
	if (isPdf(data)) return "pdf";
	if (isJpeg(data)) return "jpeg";
	if (isPng(data)) return "png";
	if (isHeic(data)) return "heic";
	return null;
}

/** Shown when {@link detectFileType} finds none of the accepted formats. */
export const NOT_SUPPORTED_MESSAGE =
	"That file isn't a supported format. Please upload a PDF, JPEG, PNG, or HEIC receipt.";

/**
 * The extension a {@link DetectableFileType} is stored under in Cloudinary.
 * HEIC keeps its own extension on the *original* blob — only the OpenAI-bound
 * copy is converted to JPEG (see `MIME_TYPE_BY_TYPE` and the `heic` upload
 * path in `cloudinary.server.ts`), so the stored file's extension still
 * reflects what the user actually uploaded.
 */
export const EXTENSION_BY_TYPE: Record<DetectableFileType, string> = {
	pdf: "pdf",
	jpeg: "jpg",
	png: "png",
	heic: "heic",
};

/** The MIME type OpenAI/browsers should treat a {@link DetectableFileType} as. */
export const MIME_TYPE_BY_TYPE: Record<DetectableFileType, string> = {
	pdf: "application/pdf",
	jpeg: "image/jpeg",
	png: "image/png",
	heic: "image/heic",
};

/**
 * The inverse of {@link MIME_TYPE_BY_TYPE} — recovers the format a stored
 * `sourceContentType` names, for callers (a saved receipt's thumbnail) that
 * only have the MIME type on hand, not the bytes {@link detectFileType} needs.
 */
export function fileTypeFromContentType(
	contentType: string,
): DetectableFileType | null {
	const entry = Object.entries(MIME_TYPE_BY_TYPE).find(
		([, mime]) => mime === contentType,
	);
	return entry ? (entry[0] as DetectableFileType) : null;
}

/**
 * Cloudinary resource type each format uploads as. PDFs are opaque binary
 * blobs to Cloudinary (`raw`); images get `image`, which is what makes
 * eager transforms (e.g. HEIC -> JPEG) available at all.
 */
export const RESOURCE_TYPE_BY_TYPE: Record<
	DetectableFileType,
	"raw" | "image"
> = {
	pdf: "raw",
	jpeg: "image",
	png: "image",
	heic: "image",
};
