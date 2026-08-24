/**
 * Probes a PDF for a meaningful embedded text layer via poppler's
 * `pdftotext -layout`. A PDF that has one (an "email-pdf" capture, per
 * bench/README.md) routes to the cheap text path instead of vision; a scan
 * with no text layer falls through to the same path as a photo.
 *
 * The shell-out is injectable so callers (and tests) can run this without
 * `pdftotext` installed — the bench CI job's corpus-free unit tests never
 * need the real binary.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Bump when the probe command or its interpretation changes — invalidates only this prep's cache entries. */
export const PDF_TEXT_PROBE_VERSION = "v1";

/**
 * Below this many non-whitespace characters, a PDF's "text layer" is treated
 * as absent — a scanned page with no OCR layer often still yields a few
 * stray characters (form-field labels, a watermark) that aren't a usable
 * transcription.
 */
const MIN_MEANINGFUL_CHARS = 20;

/** Runs `pdftotext` with the given arguments and returns its stdout. */
export type PdftotextRunner = (args: string[]) => string;

const runPdftotextForReal: PdftotextRunner = (args) =>
	execFileSync("pdftotext", args, { encoding: "utf-8" });

/** Returns the extracted text, or `null` when the PDF has no meaningful text layer. */
export function probePdfTextLayer(
	pdfBytes: Uint8Array,
	runPdftotext: PdftotextRunner = runPdftotextForReal,
): string | null {
	const dir = mkdtempSync(join(tmpdir(), "bench-pdf-probe-"));
	try {
		const inPath = join(dir, "input.pdf");
		writeFileSync(inPath, pdfBytes);
		// "-" as the output path means "write to stdout" rather than a file.
		const text = runPdftotext(["-layout", inPath, "-"]);
		const meaningful = text.replace(/\s/g, "").length >= MIN_MEANINGFUL_CHARS;
		return meaningful ? text : null;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
