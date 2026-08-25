/**
 * The `tiled` prep's slicing logic: split a tall image into overlapping
 * vertical strips.
 *
 * bench/README.md's pixel-budget finding is about aspect ratio, not raw
 * megapixels: a 1206x10339 Lidl app-share PNG constrained into a ~2048px
 * box lands near 246px wide — about 6px per character. Slicing the image
 * into strips that are each individually within the budget means every
 * strip is handed to the model at (close to) full resolution instead of
 * the whole receipt being squeezed into one undersized box. It is also the
 * direct fix for `anthropic-vision`'s 8000px rejection and
 * `aws-textract`'s 10MB ceiling on these same images (see bench/README.md).
 *
 * Strips overlap so a line straddling a cut is fully readable in at least
 * one strip — `merge-tiles.ts` de-dupes the line it then reads twice.
 */

import sharp from "sharp";

/** Bump on any change to slicing geometry — invalidates only this prep's cache entries. */
export const TILE_VERSION = "v1";

/** Matches `downscale-fit`'s budget: a strip this tall (or shorter) needs no further resize. */
export const TILE_HEIGHT_PX = 2048;

/**
 * Generous relative to a receipt's line height — large enough that a line
 * cut exactly at a strip boundary is still wholly contained in the
 * following strip's overlap region.
 */
export const TILE_OVERLAP_PX = 320;

export type TileRegion = {
	top: number;
	left: number;
	width: number;
	height: number;
};

/**
 * Plans non-degenerate vertical strips covering `[0, height)`, each up to
 * `TILE_HEIGHT_PX` tall and overlapping the previous by `TILE_OVERLAP_PX`.
 * An image that already fits in one strip plans exactly one region spanning
 * the whole image — the caller treats a single-region plan as "no tiling
 * needed" rather than a degenerate tile.
 */
export function planTiles(width: number, height: number): TileRegion[] {
	if (width <= 0 || height <= 0) return [];
	if (height <= TILE_HEIGHT_PX) return [{ top: 0, left: 0, width, height }];

	const step = TILE_HEIGHT_PX - TILE_OVERLAP_PX;
	const regions: TileRegion[] = [];
	let top = 0;
	for (;;) {
		const tileHeight = Math.min(TILE_HEIGHT_PX, height - top);
		regions.push({ top, left: 0, width, height: tileHeight });
		if (top + tileHeight >= height) break;
		top += step;
	}
	return regions;
}

/** Crops `bytes` to `region` and re-encodes as JPEG. */
export async function extractTile(
	bytes: Uint8Array,
	region: TileRegion,
): Promise<Uint8Array> {
	return sharp(bytes).extract(region).jpeg().toBuffer();
}
