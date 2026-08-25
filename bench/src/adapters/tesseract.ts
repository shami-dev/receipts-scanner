/**
 * OCRs a prepared image with the local `tesseract` CLI — no network call, no
 * per-page fee, the zero-marginal-cost half of `local-ocr`'s "establishes
 * the floor" (bench plan). Only the OCR step is free; the extracted text
 * still goes to a cheap text-only model in `local-ocr.ts`, the same
 * text-instead-of-vision shape as `pdf-text.ts`.
 *
 * `tesseract` only operates on files, not stdin/stdout for its default
 * output mode, so this round-trips through a temp directory — same shape as
 * `decode-heic.ts`. The shell-out is injectable so callers (and tests) can
 * run this without `tesseract` installed, which is not on the machine by
 * default (bench plan: "needs a `brew install`, none present today") and
 * the bench CI job's corpus-free unit tests never need the real binary.
 *
 * Language data: `brew install tesseract` ships only `eng`/`osd`/`snum` —
 * this corpus is Portuguese receipts, so a real run also needs `por.traineddata`
 * (https://github.com/tesseract-ocr/tessdata) dropped into tesseract's
 * `tessdata` directory (`brew --prefix tesseract`/share/tessdata). Not
 * vendored here: same "assumed present on the dev machine" status as `sips`
 * and `pdftotext`, and per-language model files are tens of megabytes.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Bump when the OCR command, language, or output mode changes. */
export const TESSERACT_VERSION = "v1";

/** Runs `tesseract` with the given arguments; throws on a non-zero exit. */
export type TesseractRunner = (args: string[]) => void;

const runTesseractForReal: TesseractRunner = (args) => {
	execFileSync("tesseract", args, { stdio: "ignore" });
};

const IMAGE_EXTENSION: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
};

/** Runs local OCR over prepared image bytes and returns the recognized text. */
export function ocrImage(
	imageBytes: Uint8Array,
	mime: string,
	runTesseract: TesseractRunner = runTesseractForReal,
): string {
	const extension = IMAGE_EXTENSION[mime];
	if (extension === undefined) {
		throw new Error(`tesseract: unsupported image mime "${mime}"`);
	}
	const dir = mkdtempSync(join(tmpdir(), "bench-tesseract-"));
	try {
		const inPath = join(dir, `input.${extension}`);
		const outBase = join(dir, "output");
		writeFileSync(inPath, imageBytes);
		// tesseract appends ".txt" to the output base itself.
		runTesseract([inPath, outBase, "-l", "por"]);
		return readFileSync(`${outBase}.txt`, "utf-8");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
