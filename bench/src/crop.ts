/**
 * The `cropped` prep: detect the receipt's bounding box in a photo and crop
 * the surrounding background out before handing the image to a vision
 * model.
 *
 * bench/README.md's pixel-budget finding is about aspect ratio and printed
 * character size, not raw megapixel count — a 24MP phone photo where the
 * receipt fills half the frame wastes budget on a table, a hand or a floor.
 * This prep spends the budget on the receipt instead: crop to its bounding
 * box, then apply the same fixed-budget resize `downscale-fit` uses, so
 * `cropped` and `downscale-fit` differ in exactly one thing — what fraction
 * of the frame is receipt — per the plan's one-variable-at-a-time rule.
 *
 * Detection is a brightness heuristic, not a receipt classifier: printed
 * receipt paper reads reliably brighter than what surrounds it in this
 * corpus's photos (a table, a hand, a floor). bench/README.md is explicit
 * this corpus is "one household, one country, one phone" — a general-purpose
 * document detector is not in scope, and this heuristic does not claim to be
 * one.
 */

import sharp from "sharp";
import { DOWNSCALE_FIT_MAX_PX } from "./downscale";

/** Bump on any change to detection or crop geometry — invalidates only this prep's cache entries. */
export const CROP_VERSION = "v1";

/** Detection runs on a small downsample for speed; the box is scaled back to the source's own coordinates. */
const ANALYSIS_WIDTH = 200;

/** Border strip (fraction of the shorter dimension) sampled to estimate background brightness. */
const BORDER_FRACTION = 0.04;

/** A pixel counts as "receipt" once its luminance exceeds the estimated background by this many 0-255 levels. */
const BRIGHTNESS_DELTA = 30;

/** A row/column joins the bounding box only once this fraction of it reads as "receipt" — filters stray bright pixels rather than the receipt itself. */
const LINE_COVERAGE_THRESHOLD = 0.2;

/** Padding added around the detected box, as a fraction of the box's own size, so edge text is not clipped. */
const PADDING_FRACTION = 0.03;

/** A detected box covering at least this fraction of the frame is treated as "the whole frame" — cropping it would do nothing meaningful (an app screenshot, an already-tight photo). */
const SKIP_COVERAGE_THRESHOLD = 0.97;

export type BoundingBox = {
	left: number;
	top: number;
	width: number;
	height: number;
};

function estimateBackgroundLuminance(
	pixels: Uint8Array,
	width: number,
	height: number,
): number {
	const borderPx = Math.max(
		1,
		Math.round(Math.min(width, height) * BORDER_FRACTION),
	);
	let sum = 0;
	let count = 0;
	for (let y = 0; y < height; y++) {
		const onBorderRow = y < borderPx || y >= height - borderPx;
		for (let x = 0; x < width; x++) {
			const onBorder = onBorderRow || x < borderPx || x >= width - borderPx;
			if (!onBorder) continue;
			sum += pixels[y * width + x];
			count++;
		}
	}
	return count > 0 ? sum / count : 0;
}

/** Detects the receipt's bounding box in an already-decoded grayscale buffer, in that buffer's own coordinate space. */
function detectBoxInGray(
	pixels: Uint8Array,
	width: number,
	height: number,
): BoundingBox {
	const background = estimateBackgroundLuminance(pixels, width, height);
	const threshold = background + BRIGHTNESS_DELTA;

	const rowCoverage = new Array<number>(height).fill(0);
	const colCoverage = new Array<number>(width).fill(0);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (pixels[y * width + x] >= threshold) {
				rowCoverage[y]++;
				colCoverage[x]++;
			}
		}
	}

	let top = -1;
	let bottom = -1;
	for (let y = 0; y < height; y++) {
		if (rowCoverage[y] / width < LINE_COVERAGE_THRESHOLD) continue;
		if (top === -1) top = y;
		bottom = y;
	}

	let left = -1;
	let right = -1;
	for (let x = 0; x < width; x++) {
		if (colCoverage[x] / height < LINE_COVERAGE_THRESHOLD) continue;
		if (left === -1) left = x;
		right = x;
	}

	if (top === -1 || left === -1) {
		return { left: 0, top: 0, width, height };
	}

	const boxWidth = right - left + 1;
	const boxHeight = bottom - top + 1;
	const padX = Math.round(boxWidth * PADDING_FRACTION);
	const padY = Math.round(boxHeight * PADDING_FRACTION);

	const paddedLeft = Math.max(0, left - padX);
	const paddedTop = Math.max(0, top - padY);
	const paddedRight = Math.min(width - 1, right + padX);
	const paddedBottom = Math.min(height - 1, bottom + padY);

	return {
		left: paddedLeft,
		top: paddedTop,
		width: paddedRight - paddedLeft + 1,
		height: paddedBottom - paddedTop + 1,
	};
}

/** Detects the receipt's bounding box in `bytes`, in the *original* image's own coordinate space. */
export async function detectReceiptBox(
	bytes: Uint8Array,
): Promise<BoundingBox> {
	const metadata = await sharp(bytes).metadata();
	const width = metadata.width ?? 0;
	const height = metadata.height ?? 0;
	if (width === 0 || height === 0) return { left: 0, top: 0, width, height };

	const analysisWidth = Math.min(ANALYSIS_WIDTH, width);
	const scale = analysisWidth / width;
	const analysisHeight = Math.max(1, Math.round(height * scale));

	const { data } = await sharp(bytes)
		.resize({ width: analysisWidth, height: analysisHeight, fit: "fill" })
		.grayscale()
		.raw()
		.toBuffer({ resolveWithObject: true });

	const box = detectBoxInGray(data, analysisWidth, analysisHeight);

	// Scaling the analysis-space box back up rounds each edge independently,
	// which can push `left + width` (or `top + height`) a pixel or two past
	// the source's real dimensions — `sharp().extract()` throws on that
	// rather than clamping it itself, and a real corpus receipt hit exactly
	// this. Clamp to the source's own bounds here so every caller gets a box
	// `sharp` will always accept.
	const left = clamp(Math.round(box.left / scale), 0, width - 1);
	const top = clamp(Math.round(box.top / scale), 0, height - 1);
	const boxWidth = clamp(Math.round(box.width / scale), 1, width - left);
	const boxHeight = clamp(Math.round(box.height / scale), 1, height - top);

	return { left, top, width: boxWidth, height: boxHeight };
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

/** True when `box` covers enough of the frame that cropping to it would not meaningfully change the image. */
export function coversWholeFrame(
	box: BoundingBox,
	width: number,
	height: number,
): boolean {
	if (width === 0 || height === 0) return true;
	return (box.width * box.height) / (width * height) >= SKIP_COVERAGE_THRESHOLD;
}

/** Crops to `box`, then resizes to fit the same fixed pixel budget `downscale-fit` uses. Always emits JPEG. */
export async function cropToBox(
	bytes: Uint8Array,
	box: BoundingBox,
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
	const { data, info } = await sharp(bytes)
		.extract(box)
		.resize({
			width: DOWNSCALE_FIT_MAX_PX,
			height: DOWNSCALE_FIT_MAX_PX,
			fit: "inside",
			withoutEnlargement: true,
		})
		.jpeg()
		.toBuffer({ resolveWithObject: true });
	return { bytes: data, width: info.width, height: info.height };
}
