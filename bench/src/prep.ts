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
 * Four competing named preps, scored head to head:
 *
 * - `raw` — the control, and what the app does today.
 * - `downscale-fit` — resize to the provider's documented budget ourselves.
 * - `tiled` — split a tall image into overlapping vertical strips
 *   (`tile.ts`), each individually within budget. `PreparedInput.tiles` is
 *   left unset when the image already fits in one strip, so a short image
 *   behaves exactly like `raw` under this prep. `runner.ts` is what actually
 *   turns a multi-tile input into multiple adapter calls, merged by
 *   `merge-tiles.ts` — this module only plans and cuts the strips.
 * - `cropped` — detect the receipt's bounding box (`crop.ts`) and crop the
 *   background out before the same fixed-budget resize `downscale-fit` uses.
 *
 * Every HEIC decode, downscale-fit resize, tile cut and crop is
 * content-addressed cached (bench/src/cache.ts) — once per (source bytes,
 * prep, prep version), ever.
 */

import { detectFileType } from "../../app/lib/file-type";
import { CACHE_DIR, cacheGet, cacheKey, cacheSet } from "./cache";
import {
	CROP_VERSION,
	coversWholeFrame,
	cropToBox,
	detectReceiptBox,
} from "./crop";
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
import { extractTile, planTiles, TILE_VERSION } from "./tile";

export const PREP_NAMES = ["raw", "downscale-fit", "tiled", "cropped"] as const;
export type PrepName = (typeof PREP_NAMES)[number];

export type PreparedInput = {
	kind: "image" | "pdf";
	bytes: Uint8Array;
	mime: string;
	width?: number;
	height?: number;
	/** Set for a PDF whose embedded text layer had meaningful content. */
	textLayer?: string;
	/**
	 * Set by the `tiled` prep when the source image needed more than one
	 * strip. Each entry is itself a plain single-image `PreparedInput` (never
	 * nested tiles of its own) covering one vertical band, in top-to-bottom
	 * order. `runner.ts` calls the adapter once per tile and merges the
	 * results; an adapter itself never has to know a tile is not a whole
	 * receipt.
	 */
	tiles?: PreparedInput[];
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

async function croppedCached(
	bytes: Uint8Array,
	cacheDir: string,
): Promise<Uint8Array> {
	const key = cacheKey(bytes, "cropped", CROP_VERSION);
	const cached = cacheGet(key, "jpg", cacheDir);
	if (cached) return cached;
	const dims = await imageDims(bytes);
	const box = await detectReceiptBox(bytes);
	const finalBox = coversWholeFrame(box, dims.width, dims.height)
		? { left: 0, top: 0, width: dims.width, height: dims.height }
		: box;
	const { bytes: cropped } = await cropToBox(bytes, finalBox);
	cacheSet(key, "jpg", cropped, cacheDir);
	return cropped;
}

/** Cuts (or reads back from cache) every strip a tiling plan calls for, in plan order. */
async function tiledCached(
	bytes: Uint8Array,
	cacheDir: string,
	plan: ReturnType<typeof planTiles>,
): Promise<Uint8Array[]> {
	const tiles: Uint8Array[] = [];
	for (let i = 0; i < plan.length; i++) {
		const key = cacheKey(bytes, `tiled-${i}`, TILE_VERSION);
		const cached = cacheGet(key, "jpg", cacheDir);
		if (cached) {
			tiles.push(cached);
			continue;
		}
		const tile = await extractTile(bytes, plan[i]);
		cacheSet(key, "jpg", tile, cacheDir);
		tiles.push(tile);
	}
	return tiles;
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

	if (prepName === "downscale-fit") {
		const resized = await downscaleFitCached(rasterBytes, cacheDir);
		const dims = await imageDims(resized);
		return { kind: "image", bytes: resized, mime: IMAGE_MIME.jpeg, ...dims };
	}

	if (prepName === "cropped") {
		const cropped = await croppedCached(rasterBytes, cacheDir);
		const dims = await imageDims(cropped);
		return { kind: "image", bytes: cropped, mime: IMAGE_MIME.jpeg, ...dims };
	}

	// prepName === "tiled"
	const dims = await imageDims(rasterBytes);
	const plan = planTiles(dims.width, dims.height);
	const tiles =
		plan.length > 1
			? (await tiledCached(rasterBytes, cacheDir, plan)).map(
					(bytes, i): PreparedInput => ({
						kind: "image",
						bytes,
						mime: IMAGE_MIME.jpeg,
						width: plan[i].width,
						height: plan[i].height,
					}),
				)
			: undefined;
	return {
		kind: "image",
		bytes: rasterBytes,
		mime: kind === "heic" ? IMAGE_MIME.jpeg : IMAGE_MIME[kind],
		...dims,
		tiles,
	};
}
