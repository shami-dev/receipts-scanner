import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ocrImage, type TesseractRunner } from "./tesseract";

describe("ocrImage", () => {
	it("writes the image bytes, runs tesseract with -l por, and returns its output text", () => {
		let seenArgs: string[] | undefined;
		const runTesseract: TesseractRunner = (args) => {
			seenArgs = args;
			// tesseract's real behaviour: write "<outBase>.txt" itself.
			const outBase = args[1];
			if (outBase === undefined) throw new Error("no output base arg");
			writeFileSync(`${outBase}.txt`, "TOTAL 1,29\n");
		};

		const text = ocrImage(
			new Uint8Array([1, 2, 3]),
			"image/jpeg",
			runTesseract,
		);

		expect(text).toBe("TOTAL 1,29\n");
		expect(seenArgs?.[0]).toMatch(/input\.jpg$/);
		expect(seenArgs).toContain("-l");
		expect(seenArgs).toContain("por");
	});

	it("throws for an unsupported mime type", () => {
		expect(() =>
			ocrImage(new Uint8Array([1]), "image/webp", () => {
				throw new Error("should not be called");
			}),
		).toThrow(/unsupported image mime/);
	});
});
