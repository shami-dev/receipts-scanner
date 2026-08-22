/**
 * PDF sniffing by magic bytes.
 *
 * The upload route used to accept a file on `file.type` and the filename
 * extension alone. Both are client-controlled — a browser sends whatever MIME
 * type it infers, and `curl` sends whatever it is told — so a renamed `.txt`
 * reached OpenAI and Cloudinary. The bytes are the only part of an upload the
 * client cannot lie about.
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
