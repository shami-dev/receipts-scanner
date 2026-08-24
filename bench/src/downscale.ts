/**
 * The `downscale-fit` prep: resize an image to a fixed pixel budget
 * ourselves, rather than letting the provider do it silently.
 *
 * bench/README.md's pixel-budget finding is why this prep exists: every
 * vision API downscales before the model sees anything, and a 1206×10036
 * Lidl app-share PNG constrained into a ~2048px box lands near 246px wide —
 * about 6px per character. Resizing here makes that number known instead of
 * inferred, and lets `downscale-fit` compete head to head against `raw` (the
 * control, and what the app does today).
 */

import sharp from "sharp";

/** Bump when the resize target or output format changes — invalidates only this prep's cache entries. */
export const DOWNSCALE_FIT_VERSION = "v1";

/** The documented vision-API budget this prep targets — see the module doc above. */
export const DOWNSCALE_FIT_MAX_PX = 2048;

export type ImageDims = { width: number; height: number };

/** Reads an image's pixel dimensions without decoding the full image. */
export async function imageDims(bytes: Uint8Array): Promise<ImageDims> {
	const metadata = await sharp(bytes).metadata();
	return { width: metadata.width ?? 0, height: metadata.height ?? 0 };
}

/**
 * Resizes `bytes` to fit within a `DOWNSCALE_FIT_MAX_PX` square, preserving
 * aspect ratio and never enlarging a smaller source. Always emits JPEG,
 * matching the app's and every adapter's expected input.
 */
export async function downscaleFit(
	bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; dims: ImageDims }> {
	const { data, info } = await sharp(bytes)
		.resize({
			width: DOWNSCALE_FIT_MAX_PX,
			height: DOWNSCALE_FIT_MAX_PX,
			fit: "inside",
			withoutEnlargement: true,
		})
		.jpeg()
		.toBuffer({ resolveWithObject: true });
	return { bytes: data, dims: { width: info.width, height: info.height } };
}
