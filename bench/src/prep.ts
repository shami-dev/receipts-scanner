/**
 * Turns a raw corpus source file into the `PreparedInput` an extraction
 * adapter reads. Two things always happen regardless of which named prep is
 * requested:
 *
 * - `decode` — HEIC is always converted to JPEG first. No adapter under
 *   evaluation accepts HEIC directly (see bench/README.md), so this is a
 *   prerequisite, not a competing variant.
 * - `probe` — a PDF's embedded text layer is checked; when meaningful, the
 *   runner routes to the cheap text path instead of vision. Rastering a PDF
 *   for the vision path is out of scope here.
 *
 * `raw` and `downscale-fit` are the two competing named preps in this PR —
 * `tiled` and `cropped` follow in `feat/bench-prep-variants`.
 *
 * Every HEIC decode and downscale-fit resize is content-addressed cached
 * (bench/src/cache.ts) — once per (source bytes, prep, prep version), ever.
 */

import { detectFileType } from "../../app/lib/file-type";
import { CACHE_DIR, cacheGet, cacheKey, cacheSet } from "./cache";
import {
	decodeHeicToJpeg,
	HEIC_DECODE_VERSION,
	type SipsRunner,
} from "./decode-heic";
import { DOWNSCALE_FIT_VERSION, downscaleFit, imageDims } from "./downscale";
import {
	PDF_TEXT_PROBE_VERSION,
	type PdftotextRunner,
	probePdfTextLayer,
} from "./probe-pdf-text";

export const PREP_NAMES = ["raw", "downscale-fit"] as const;
export type PrepName = (typeof PREP_NAMES)[number];

export type PreparedInput = {
	kind: "image" | "pdf";
	bytes: Uint8Array;
	mime: string;
	width?: number;
	height?: number;
	/** Set for a PDF whose embedded text layer had meaningful content. */
	textLayer?: string;
};

export type PrepSource = {
	/** The corpus filename, e.g. "2026-08-20_lidl_001.HEIC" — used only for the error message below. */
	file: string;
	bytes: Uint8Array;
};

/** Injectable in tests so `prepare()` never needs `sips`/`pdftotext` installed. */
export type PrepDeps = {
	runSips?: SipsRunner;
	runPdftotext?: PdftotextRunner;
};

const IMAGE_MIME: Record<"jpeg" | "png", string> = {
	jpeg: "image/jpeg",
	png: "image/png",
};

function decodeHeicCached(
	bytes: Uint8Array,
	cacheDir: string,
	runSips: SipsRunner | undefined,
): Uint8Array {
	const key = cacheKey(bytes, "decode-heic", HEIC_DECODE_VERSION);
	const cached = cacheGet(key, "jpg", cacheDir);
	if (cached) return cached;
	const decoded = runSips
		? decodeHeicToJpeg(bytes, runSips)
		: decodeHeicToJpeg(bytes);
	cacheSet(key, "jpg", decoded, cacheDir);
	return decoded;
}

function probePdfTextLayerCached(
	bytes: Uint8Array,
	cacheDir: string,
	runPdftotext: PdftotextRunner | undefined,
): string | null {
	const key = cacheKey(bytes, "probe-pdf-text", PDF_TEXT_PROBE_VERSION);
	const cached = cacheGet(key, "txt", cacheDir);
	if (cached !== null) {
		const text = new TextDecoder().decode(cached);
		return text.length > 0 ? text : null;
	}
	const text = runPdftotext
		? probePdfTextLayer(bytes, runPdftotext)
		: probePdfTextLayer(bytes);
	// Cache both hits and misses — an empty file marks a confirmed "no text
	// layer" so a scanned PDF isn't re-probed on every run.
	cacheSet(key, "txt", new TextEncoder().encode(text ?? ""), cacheDir);
	return text;
}

async function downscaleFitCached(
	bytes: Uint8Array,
	cacheDir: string,
): Promise<Uint8Array> {
	const key = cacheKey(bytes, "downscale-fit", DOWNSCALE_FIT_VERSION);
	const cached = cacheGet(key, "jpg", cacheDir);
	if (cached) return cached;
	const { bytes: resized } = await downscaleFit(bytes);
	cacheSet(key, "jpg", resized, cacheDir);
	return resized;
}

export async function prepare(
	source: PrepSource,
	prepName: PrepName,
	cacheDir: string = CACHE_DIR,
	deps: PrepDeps = {},
): Promise<PreparedInput> {
	const kind = detectFileType(source.bytes);
	if (kind === null) {
		throw new Error(
			`prepare: unrecognized file type for "${source.file}" (not PDF, JPEG, PNG or HEIC)`,
		);
	}

	if (kind === "pdf") {
		const textLayer = probePdfTextLayerCached(
			source.bytes,
			cacheDir,
			deps.runPdftotext,
		);
		return {
			kind: "pdf",
			bytes: source.bytes,
			mime: "application/pdf",
			textLayer: textLayer ?? undefined,
		};
	}

	const rasterBytes =
		kind === "heic"
			? decodeHeicCached(source.bytes, cacheDir, deps.runSips)
			: source.bytes;

	if (prepName === "raw") {
		const dims = await imageDims(rasterBytes);
		return {
			kind: "image",
			bytes: rasterBytes,
			mime: kind === "heic" ? IMAGE_MIME.jpeg : IMAGE_MIME[kind],
			...dims,
		};
	}

	const resized = await downscaleFitCached(rasterBytes, cacheDir);
	const dims = await imageDims(resized);
	return { kind: "image", bytes: resized, mime: IMAGE_MIME.jpeg, ...dims };
}
