import {
	detectPaperBounds,
	type PaperBounds,
	type PaperFinder,
	toLuminance,
} from "~/lib/paper-bounds";

/** The long side, in px, of the downscaled copy the paper is found in —
 * tuned against the bench corpus, where it takes well under a millisecond. */
const PAPER_SCAN_SIZE = 128;

/**
 * Where the receipt sits inside the loaded photo, read off a small downscaled
 * copy — see `detectPaperBounds`. `null` when there is no clear paper to fit
 * to, or when the canvas can't be read (a photo served without CORS taints
 * it); either way the view falls back to fitting the whole photo.
 */
export function readPaperBounds(
	img: HTMLImageElement,
	{
		find = detectPaperBounds,
		size = PAPER_SCAN_SIZE,
	}: { find?: PaperFinder; size?: number } = {},
): PaperBounds | null {
	const scale = size / Math.max(img.naturalWidth, img.naturalHeight, 1);
	const width = Math.max(1, Math.round(img.naturalWidth * scale));
	const height = Math.max(1, Math.round(img.naturalHeight * scale));
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) return null;
	try {
		context.drawImage(img, 0, 0, width, height);
		const { data } = context.getImageData(0, 0, width, height);
		return find(toLuminance(data), width, height);
	} catch {
		return null;
	}
}
