import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
	extractTile,
	planTiles,
	TILE_HEIGHT_PX,
	TILE_OVERLAP_PX,
} from "./tile";

async function syntheticImage(
	width: number,
	height: number,
): Promise<Uint8Array> {
	return sharp({
		create: { width, height, channels: 3, background: { r: 5, g: 5, b: 5 } },
	})
		.png()
		.toBuffer();
}

describe("planTiles", () => {
	it("plans a single region spanning the whole image when it already fits", () => {
		expect(planTiles(1206, 1500)).toEqual([
			{ top: 0, left: 0, width: 1206, height: 1500 },
		]);
	});

	it("plans a single region for an image exactly at the tile height budget", () => {
		expect(planTiles(1206, TILE_HEIGHT_PX)).toEqual([
			{ top: 0, left: 0, width: 1206, height: TILE_HEIGHT_PX },
		]);
	});

	it("returns no regions for a degenerate (zero) dimension", () => {
		expect(planTiles(0, 100)).toEqual([]);
		expect(planTiles(100, 0)).toEqual([]);
	});

	it("slices a tall image (the Lidl app-share PNG shape) into overlapping strips covering the full height", () => {
		const regions = planTiles(1206, 10339);
		expect(regions.length).toBeGreaterThan(1);

		// Every strip is within budget and full width.
		for (const region of regions) {
			expect(region.width).toBe(1206);
			expect(region.height).toBeLessThanOrEqual(TILE_HEIGHT_PX);
			expect(region.left).toBe(0);
		}

		// Coverage is contiguous with no gap: each region starts at or before
		// the previous region's end.
		for (let i = 1; i < regions.length; i++) {
			const previousEnd = regions[i - 1].top + regions[i - 1].height;
			expect(regions[i].top).toBeLessThanOrEqual(previousEnd);
		}

		// The last region reaches the bottom of the image exactly.
		const last = regions[regions.length - 1];
		expect(last.top + last.height).toBe(10339);

		// Adjacent regions overlap by the configured amount (except possibly
		// the final, height-clamped region).
		for (let i = 1; i < regions.length - 1; i++) {
			const overlap =
				regions[i - 1].top + regions[i - 1].height - regions[i].top;
			expect(overlap).toBe(TILE_OVERLAP_PX);
		}
	});

	it("plans a short-and-wide image as a single region regardless of width", () => {
		expect(planTiles(4000, 500)).toEqual([
			{ top: 0, left: 0, width: 4000, height: 500 },
		]);
	});
});

describe("extractTile", () => {
	it("crops to the requested region and re-encodes as JPEG", async () => {
		const bytes = await syntheticImage(300, 900);
		const tile = await extractTile(bytes, {
			top: 100,
			left: 0,
			width: 300,
			height: 200,
		});
		expect(tile[0]).toBe(0xff);
		expect(tile[1]).toBe(0xd8);
		expect(tile[2]).toBe(0xff);
		const metadata = await sharp(tile).metadata();
		expect(metadata.width).toBe(300);
		expect(metadata.height).toBe(200);
	});
});
