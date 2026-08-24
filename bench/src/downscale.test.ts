import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { DOWNSCALE_FIT_MAX_PX, downscaleFit, imageDims } from "./downscale";

/** A synthetic solid-color PNG, so tests need no corpus fixtures. */
async function syntheticImage(
	width: number,
	height: number,
): Promise<Uint8Array> {
	return sharp({
		create: {
			width,
			height,
			channels: 3,
			background: { r: 200, g: 50, b: 50 },
		},
	})
		.png()
		.toBuffer();
}

describe("imageDims", () => {
	it("reads width and height without a full decode", async () => {
		const bytes = await syntheticImage(120, 80);
		expect(await imageDims(bytes)).toEqual({ width: 120, height: 80 });
	});
});

describe("downscaleFit", () => {
	it("leaves an image already inside the budget untouched in size", async () => {
		const bytes = await syntheticImage(400, 300);
		const { dims } = await downscaleFit(bytes);
		expect(dims).toEqual({ width: 400, height: 300 });
	});

	it("does not enlarge a source smaller than the budget", async () => {
		const bytes = await syntheticImage(50, 40);
		const { dims } = await downscaleFit(bytes);
		expect(dims).toEqual({ width: 50, height: 40 });
	});

	it("shrinks a wide image to fit within the pixel budget, preserving aspect ratio", async () => {
		// Mimics the Lidl app-share PNGs' extreme 1:8.5 aspect ratio.
		const bytes = await syntheticImage(1206, 10339);
		const { dims } = await downscaleFit(bytes);
		expect(dims.height).toBeLessThanOrEqual(DOWNSCALE_FIT_MAX_PX);
		expect(dims.width).toBeLessThanOrEqual(DOWNSCALE_FIT_MAX_PX);
		expect(dims.height).toBe(DOWNSCALE_FIT_MAX_PX);
		// Aspect ratio preserved within integer-rounding tolerance.
		expect(dims.width / dims.height).toBeCloseTo(1206 / 10339, 2);
	});

	it("shrinks a large square image to exactly the pixel budget on both axes", async () => {
		const bytes = await syntheticImage(4284, 4284);
		const { dims } = await downscaleFit(bytes);
		expect(dims).toEqual({
			width: DOWNSCALE_FIT_MAX_PX,
			height: DOWNSCALE_FIT_MAX_PX,
		});
	});

	it("always emits JPEG regardless of source format", async () => {
		const bytes = await syntheticImage(300, 300);
		const { bytes: resized } = await downscaleFit(bytes);
		expect(resized[0]).toBe(0xff);
		expect(resized[1]).toBe(0xd8);
		expect(resized[2]).toBe(0xff);
	});
});
