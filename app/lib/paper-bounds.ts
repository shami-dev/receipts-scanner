/**
 * Finding the receipt inside a photo of it, so the review preview can open
 * fitted to the paper rather than to the whole photo. A phone shot of a long
 * thermal roll on a table is mostly table: fitted to the photo's width, the
 * paper is a thin strip nobody can read.
 *
 * Pure and deliberately simple: split the pixels into light and dark with
 * Otsu's threshold, take the largest connected light region, and return its
 * box. It only answers when the answer is clear — light paper on a clearly
 * darker surface, narrower than the photo — and returns `null` otherwise, so
 * the caller falls back to fitting the whole photo. A white receipt on a white
 * table is `null`, not a guess.
 */

/** Where the paper sits in the photo, each edge as a fraction (0-1) of the
 * photo's width or height. */
export interface PaperBounds {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** The light and dark halves must differ by at least this much (0-255
 * luminance), or there is no paper-against-background to find. */
const MIN_CONTRAST = 60;
/** The paper must cover at least this share of the photo — anything smaller
 * is glare or a label, not the receipt. */
const MIN_AREA = 0.05;
/** A paper box at least this wide (as a share of the photo's width) is close
 * enough to the whole photo that fitting to it gains nothing. */
const MAX_WIDTH = 0.8;
/** Breathing room kept around the paper, as a share of the photo's width. */
const PAD = 0.02;

/** 8-bit luminance (Rec. 601 weights) from a canvas's RGBA bytes, one value
 * per pixel. Alpha is ignored — a photo has none. */
export function toLuminance(rgba: ArrayLike<number>): Uint8Array {
	const gray = new Uint8Array(Math.floor(rgba.length / 4));
	for (let i = 0; i < gray.length; i++) {
		const p = i * 4;
		gray[i] = Math.round(
			0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2],
		);
	}
	return gray;
}

/** Otsu's threshold over 8-bit luminance values: the cut that best separates
 * them into two classes. A value is "light" when it is above the result. */
export function otsuThreshold(gray: ArrayLike<number>): number {
	const histogram = new Array<number>(256).fill(0);
	for (let i = 0; i < gray.length; i++) histogram[gray[i]]++;
	const total = gray.length;
	let sumAll = 0;
	for (let v = 0; v < 256; v++) sumAll += v * histogram[v];

	let best = 0;
	let bestVariance = -1;
	let weightDark = 0;
	let sumDark = 0;
	for (let v = 0; v < 256; v++) {
		weightDark += histogram[v];
		if (weightDark === 0) continue;
		const weightLight = total - weightDark;
		if (weightLight === 0) break;
		sumDark += v * histogram[v];
		const meanDark = sumDark / weightDark;
		const meanLight = (sumAll - sumDark) / weightLight;
		const variance = weightDark * weightLight * (meanDark - meanLight) ** 2;
		if (variance > bestVariance) {
			bestVariance = variance;
			best = v;
		}
	}
	return best;
}

/** Finds the paper in a photo's 8-bit luminance, row-major, `width × height`. */
export type PaperFinder = (
	gray: ArrayLike<number>,
	width: number,
	height: number,
) => PaperBounds | null;

/**
 * The receipt's box inside a photo with a little room around it, to fit a view
 * to, or `null` when there is no clear paper or fitting to it gains nothing.
 * Meant for a small downscaled copy — a hundred or so pixels a side is plenty,
 * and the work is linear in the pixel count.
 */
export const detectPaperBounds: PaperFinder = (gray, width, height) => {
	const paper = findPaper(gray, width, height);
	if (!paper || paper.right - paper.left >= MAX_WIDTH) return null;
	return {
		left: Math.max(0, paper.left - PAD),
		right: Math.min(1, paper.right + PAD),
		top: Math.max(0, paper.top - PAD),
		bottom: Math.min(1, paper.bottom + PAD),
	};
};

/**
 * The edges of the paper themselves, however much of the photo it fills, to
 * measure on it. `null` when there is no clear paper.
 */
export const findPaper: PaperFinder = (gray, width, height) => {
	const count = width * height;
	if (width <= 0 || height <= 0 || gray.length < count) return null;

	const threshold = otsuThreshold(gray);
	let darkSum = 0;
	let darkCount = 0;
	let lightSum = 0;
	for (let i = 0; i < count; i++) {
		if (gray[i] > threshold) lightSum += gray[i];
		else {
			darkSum += gray[i];
			darkCount++;
		}
	}
	const lightCount = count - darkCount;
	if (lightCount === 0 || darkCount === 0) return null;
	if (lightSum / lightCount - darkSum / darkCount < MIN_CONTRAST) return null;

	// Largest 4-connected light region, by flood fill with an explicit stack.
	const seen = new Uint8Array(count);
	const stack = new Int32Array(count);
	let bestArea = 0;
	let best = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
	for (let start = 0; start < count; start++) {
		if (seen[start] || gray[start] <= threshold) continue;
		seen[start] = 1;
		let top = 0;
		stack[top++] = start;
		let area = 0;
		let minX = width;
		let maxX = 0;
		let minY = height;
		let maxY = 0;
		while (top > 0) {
			const at = stack[--top];
			area++;
			const x = at % width;
			const y = (at - x) / width;
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
			const neighbours = [
				x > 0 ? at - 1 : -1,
				x < width - 1 ? at + 1 : -1,
				y > 0 ? at - width : -1,
				y < height - 1 ? at + width : -1,
			];
			for (const next of neighbours) {
				if (next >= 0 && !seen[next] && gray[next] > threshold) {
					seen[next] = 1;
					stack[top++] = next;
				}
			}
		}
		if (area > bestArea) {
			bestArea = area;
			best = { minX, maxX, minY, maxY };
		}
	}

	if (bestArea < MIN_AREA * count) return null;
	return {
		left: best.minX / width,
		right: (best.maxX + 1) / width,
		top: best.minY / height,
		bottom: (best.maxY + 1) / height,
	};
};

/** How much darker or lighter than two pixels on, for a pixel to be the edge of
 * a letter. */
const INK_STEP = 38;
/** A line of print has at least this many of those. */
const INK_PER_ROW = 4;
/** Less print than this says nothing about the paper (rows). */
const LEAST_ROWS = 20;
/** The paper goes on beside the print, by this share of the print's width. */
const MARGIN = 0.06;

/**
 * Where the print is from side to side, and from where on, for a receipt that lies on something as
 * light as itself, so that its edges can't be found. Most lines have a name at
 * the left and a price at the right, which is as wide as the print goes. `null`
 * when it fills the photo anyway, as it seems to on a busy background.
 */
export const findPrint: PaperFinder = (gray, width, height) => {
	const starts: number[] = [];
	const ends: number[] = [];
	let top = height;
	for (let y = 0; y < height; y++) {
		let count = 0;
		let first = 0;
		let last = 0;
		for (let x = 2; x < width; x++) {
			const at = y * width + x;
			if (Math.abs(gray[at] - gray[at - 2]) < INK_STEP) continue;
			if (count === 0) first = x - 1;
			last = x - 1;
			count++;
		}
		if (count < INK_PER_ROW) continue;
		top = Math.min(top, y);
		starts.push(first);
		ends.push(last);
	}
	if (starts.length < LEAST_ROWS) return null;
	const byPlace = (a: number, b: number) => a - b;
	const from = starts.sort(byPlace)[Math.floor(starts.length * 0.15)];
	const to = ends.sort(byPlace)[Math.floor(ends.length * 0.85)];
	const margin = (to - from) * MARGIN;
	const left = Math.max(0, (from - margin) / width);
	const right = Math.min(1, (to + margin) / width);
	return right - left < MIN_PRINT || right - left >= MAX_WIDTH
		? null
		: { left, right, top: top / height, bottom: 1 };
};
/** Narrower than this it is a logo, or the corner of something else. */
const MIN_PRINT = 0.15;

/** A line of the receipt that has print in a column, in shares of the paper's
 * width: its middle from the top of the paper, and how tall the print is. */
export interface PrintedRow {
	middle: number;
	tall: number;
}

/** Print is at least this tall, in shares of the paper's width. What is less is
 * a rule across the paper, or dirt. */
const LEAST_TALL = 0.012;

/** The lines that have print between `left` and `right`, shares of the paper's
 * width: where a store prints its prices. */
export function findRows(
	gray: ArrayLike<number>,
	width: number,
	height: number,
	{ paper, left, right }: { paper: PaperBounds; left: number; right: number },
): PrintedRow[] {
	const paperWidth = (paper.right - paper.left) * width;
	const from = Math.round(paper.left * width + left * paperWidth);
	const to = Math.round(paper.left * width + right * paperWidth);
	const top = Math.round(paper.top * height);
	const end = Math.round(paper.bottom * height);
	const column: number[] = [];
	for (let y = top; y < end; y++) {
		for (let x = from; x < to; x++) column.push(gray[y * width + x]);
	}
	const dark = otsuThreshold(column);
	const rows: PrintedRow[] = [];
	let start: number | null = null;
	for (let y = top; y <= end; y++) {
		let hasInk = false;
		for (let x = from; x < to && y < end; x++) {
			if (gray[y * width + x] <= dark) hasInk = true;
		}
		if (hasInk) start ??= y;
		else if (start !== null) {
			const tall = (y - start) / paperWidth;
			const middle = ((start + y) / 2 - top) / paperWidth;
			if (tall >= LEAST_TALL) rows.push({ middle, tall });
			start = null;
		}
	}
	return rows;
}
