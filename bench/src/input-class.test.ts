import { describe, expect, it } from "vitest";
import {
	classifyInput,
	INPUT_CLASSES,
	LARGE_PHOTO_MEGAPIXELS,
	TALL_ASPECT_RATIO,
} from "./input-class";
import type { PreparedInput } from "./prep";

const image = (width: number, height: number): PreparedInput => ({
	kind: "image",
	bytes: new Uint8Array([1]),
	mime: "image/jpeg",
	width,
	height,
});

describe("classifyInput", () => {
	it("splits PDFs on whether prep found a text layer", () => {
		const pdf = {
			kind: "pdf" as const,
			bytes: new Uint8Array([1]),
			mime: "application/pdf",
		};
		expect(classifyInput({ ...pdf, textLayer: "TOTAL 12,34" })).toBe(
			"pdf-text-layer",
		);
		expect(classifyInput(pdf)).toBe("pdf-no-text-layer");
	});

	it("classifies the corpus's two real image populations apart", () => {
		// The app-share PNGs (1206 x ~9.1-10.3k) and the phone photos
		// (4032x3024 to 5712x4284) as prep actually measures them.
		expect(classifyInput(image(1206, 9583))).toBe("tall-narrow-render");
		expect(classifyInput(image(1206, 10339))).toBe("tall-narrow-render");
		expect(classifyInput(image(5712, 4284))).toBe("large-photo");
		expect(classifyInput(image(4284, 5712))).toBe("large-photo");
		expect(classifyInput(image(4032, 3024))).toBe("large-photo");
	});

	it("prefers the aspect-ratio class over the megapixel one", () => {
		// An app-share strip is 11-12.5 MP, over the large-photo threshold —
		// tall-and-narrow has to win or every app-share receipt would route to
		// the photo config.
		const strip = image(1206, 10339);
		expect((1206 * 10339) / 1e6).toBeGreaterThan(LARGE_PHOTO_MEGAPIXELS);
		expect(classifyInput(strip)).toBe("tall-narrow-render");
	});

	it("treats the thresholds as inclusive lower bounds", () => {
		expect(classifyInput(image(1000, 1000 * TALL_ASPECT_RATIO))).toBe(
			"tall-narrow-render",
		);
		expect(classifyInput(image(1000, 1000 * TALL_ASPECT_RATIO - 1))).toBe(
			"small-image",
		);
		expect(
			classifyInput(image(4000, (LARGE_PHOTO_MEGAPIXELS * 1e6) / 4000)),
		).toBe("large-photo");
	});

	it("falls back to small-image when dimensions are unreadable", () => {
		expect(
			classifyInput({
				kind: "image",
				bytes: new Uint8Array([1]),
				mime: "image/png",
			}),
		).toBe("small-image");
		expect(classifyInput(image(0, 5000))).toBe("small-image");
	});

	it("only ever returns a declared class", () => {
		const inputs = [
			image(100, 100),
			image(1206, 9583),
			image(5712, 4284),
			{
				kind: "pdf" as const,
				bytes: new Uint8Array(),
				mime: "application/pdf",
			},
		];
		for (const input of inputs) {
			expect(INPUT_CLASSES).toContain(classifyInput(input));
		}
	});
});
