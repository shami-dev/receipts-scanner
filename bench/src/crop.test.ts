import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
	CROP_VERSION,
	coversWholeFrame,
	cropToBox,
	detectReceiptBox,
} from "./crop";
import { DOWNSCALE_FIT_MAX_PX } from "./downscale";

type Rect = { left: number; top: number; width: number; height: number };

/** A dark background with one bright rectangle composited in, mimicking a receipt photographed on a table. */
async function imageWithRect(
	bgWidth: number,
	bgHeight: number,
	rect: Rect,
): Promise<Uint8Array> {
	const rectBuf = await sharp({
		create: {
			width: rect.width,
			height: rect.height,
			channels: 3,
			background: { r: 230, g: 230, b: 230 },
		},
	})
		.png()
		.toBuffer();
	return sharp({
		create: {
			width: bgWidth,
			height: bgHeight,
			channels: 3,
			background: { r: 20, g: 20, b: 20 },
		},
	})
		.composite([{ input: rectBuf, left: rect.left, top: rect.top }])
		.png()
		.toBuffer();
}

async function uniformImage(
	width: number,
	height: number,
): Promise<Uint8Array> {
	return sharp({
		create: {
			width,
			height,
			channels: 3,
			background: { r: 128, g: 128, b: 128 },
		},
	})
		.png()
		.toBuffer();
}

describe("detectReceiptBox", () => {
	it("finds a bright rectangle on a dark background, within tolerance of downsample rounding", async () => {
		const rect = { left: 100, top: 50, width: 150, height: 180 };
		const bytes = await imageWithRect(400, 300, rect);
		const box = await detectReceiptBox(bytes);

		expect(box.left).toBeGreaterThan(rect.left - 25);
		expect(box.left).toBeLessThan(rect.left + 25);
		expect(box.top).toBeGreaterThan(rect.top - 25);
		expect(box.top).toBeLessThan(rect.top + 25);
		expect(box.width).toBeGreaterThan(rect.width - 30);
		expect(box.width).toBeLessThan(rect.width + 30);
		expect(box.height).toBeGreaterThan(rect.height - 30);
		expect(box.height).toBeLessThan(rect.height + 30);

		// The box stays well inside the frame — it did not just grab everything.
		expect(box.width).toBeLessThan(400 * 0.8);
		expect(box.height).toBeLessThan(300 * 0.8);
	});

	it("falls back to the whole frame when there is no brightness contrast to detect", async () => {
		const bytes = await uniformImage(200, 150);
		const box = await detectReceiptBox(bytes);
		expect(box).toEqual({ left: 0, top: 0, width: 200, height: 150 });
	});

	it("handles a rectangle flush against one edge of the frame", async () => {
		const rect = { left: 0, top: 0, width: 100, height: 100 };
		const bytes = await imageWithRect(300, 300, rect);
		const box = await detectReceiptBox(bytes);
		expect(box.left).toBeLessThan(30);
		expect(box.top).toBeLessThan(30);
	});
});

describe("coversWholeFrame", () => {
	it("is true when the box is (nearly) the whole frame", () => {
		expect(
			coversWholeFrame({ left: 0, top: 0, width: 198, height: 148 }, 200, 150),
		).toBe(true);
	});

	it("is false when the box is a small fraction of the frame", () => {
		expect(
			coversWholeFrame({ left: 50, top: 50, width: 50, height: 50 }, 400, 300),
		).toBe(false);
	});
});

describe("cropToBox", () => {
	it("crops to the box without resizing when the box is already within budget", async () => {
		const bytes = await imageWithRect(400, 300, {
			left: 50,
			top: 50,
			width: 200,
			height: 150,
		});
		const result = await cropToBox(bytes, {
			left: 50,
			top: 50,
			width: 200,
			height: 150,
		});
		expect(result.width).toBe(200);
		expect(result.height).toBe(150);
		expect(result.bytes[0]).toBe(0xff);
		expect(result.bytes[1]).toBe(0xd8);
	});

	it("resizes a box larger than the pixel budget, preserving aspect ratio", async () => {
		const bytes = await imageWithRect(4284, 5712, {
			left: 0,
			top: 0,
			width: 4284,
			height: 5712,
		});
		const result = await cropToBox(bytes, {
			left: 0,
			top: 0,
			width: 4284,
			height: 5712,
		});
		expect(result.height).toBeLessThanOrEqual(DOWNSCALE_FIT_MAX_PX);
		expect(result.width).toBeLessThanOrEqual(DOWNSCALE_FIT_MAX_PX);
		expect(result.height).toBe(DOWNSCALE_FIT_MAX_PX);
	});
});

describe("CROP_VERSION", () => {
	it("is a non-empty version tag", () => {
		expect(CROP_VERSION.length).toBeGreaterThan(0);
	});
});
