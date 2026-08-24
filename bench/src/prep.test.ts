import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prepare } from "./prep";

let cacheDir: string;

beforeEach(() => {
	cacheDir = mkdtempSync(join(tmpdir(), "bench-prep-test-"));
});

afterEach(() => {
	rmSync(cacheDir, { recursive: true, force: true });
});

async function syntheticJpeg(
	width: number,
	height: number,
): Promise<Uint8Array> {
	return sharp({
		create: { width, height, channels: 3, background: { r: 10, g: 20, b: 30 } },
	})
		.jpeg()
		.toBuffer();
}

/** A minimal `ftyp` box with a HEIC major brand — enough for detectFileType to sniff it as HEIC. */
function fakeHeicBytes(): Uint8Array {
	return new Uint8Array([
		0x00,
		0x00,
		0x00,
		0x18,
		0x66,
		0x74,
		0x79,
		0x70,
		...new TextEncoder().encode("heic"),
	]);
}

function fakePdfBytes(): Uint8Array {
	return new TextEncoder().encode("%PDF-1.7\n%fake\n");
}

describe("prepare", () => {
	it("throws on an unrecognized file type", async () => {
		const bytes = new TextEncoder().encode("not a receipt");
		await expect(
			prepare({ file: "mystery.bin", bytes }, "raw", cacheDir),
		).rejects.toThrow(/unrecognized file type/);
	});

	it("passes a JPEG through untouched under the raw prep, reporting its real dimensions", async () => {
		const bytes = await syntheticJpeg(300, 200);
		const result = await prepare(
			{ file: "receipt.jpg", bytes },
			"raw",
			cacheDir,
		);
		expect(result.kind).toBe("image");
		expect(result.mime).toBe("image/jpeg");
		expect(result.width).toBe(300);
		expect(result.height).toBe(200);
		expect(result.bytes).toEqual(Buffer.from(bytes));
	});

	it("downscale-fit shrinks a JPEG over budget and re-encodes to JPEG", async () => {
		const bytes = await syntheticJpeg(4284, 5712);
		const result = await prepare(
			{ file: "receipt.jpg", bytes },
			"downscale-fit",
			cacheDir,
		);
		expect(result.kind).toBe("image");
		expect(result.mime).toBe("image/jpeg");
		expect(result.width).toBeLessThanOrEqual(2048);
		expect(result.height).toBeLessThanOrEqual(2048);
	});

	it("decodes HEIC to JPEG via the injected sips runner before either prep runs", async () => {
		const decodedJpeg = await syntheticJpeg(100, 100);
		let sipsCalls = 0;
		const result = await prepare(
			{ file: "receipt.HEIC", bytes: fakeHeicBytes() },
			"raw",
			cacheDir,
			{
				runSips: (args) => {
					sipsCalls++;
					writeFileSync(args[args.length - 1], decodedJpeg);
				},
			},
		);
		expect(sipsCalls).toBe(1);
		expect(result.kind).toBe("image");
		expect(result.mime).toBe("image/jpeg");
		expect(result.width).toBe(100);
		expect(result.height).toBe(100);
	});

	it("caches the HEIC decode so a second prepare() call does not re-invoke sips", async () => {
		const decodedJpeg = await syntheticJpeg(50, 50);
		let sipsCalls = 0;
		const deps = {
			runSips: (args: string[]) => {
				sipsCalls++;
				writeFileSync(args[args.length - 1], decodedJpeg);
			},
		};
		const source = { file: "receipt.HEIC", bytes: fakeHeicBytes() };
		await prepare(source, "raw", cacheDir, deps);
		await prepare(source, "raw", cacheDir, deps);
		expect(sipsCalls).toBe(1);
	});

	it("probes a PDF's text layer via the injected pdftotext runner and does not raster it", async () => {
		let pdftotextCalls = 0;
		const result = await prepare(
			{ file: "receipt.pdf", bytes: fakePdfBytes() },
			"raw",
			cacheDir,
			{
				runPdftotext: () => {
					pdftotextCalls++;
					return "CONTINENTE\nTOTAL   1,29\n".repeat(3);
				},
			},
		);
		expect(pdftotextCalls).toBe(1);
		expect(result.kind).toBe("pdf");
		expect(result.mime).toBe("application/pdf");
		expect(result.textLayer).toContain("CONTINENTE");
		expect(result.width).toBeUndefined();
	});

	it("leaves textLayer undefined for a PDF with no meaningful text layer", async () => {
		const result = await prepare(
			{ file: "scan.pdf", bytes: fakePdfBytes() },
			"raw",
			cacheDir,
			{ runPdftotext: () => "" },
		);
		expect(result.textLayer).toBeUndefined();
	});

	it("caches the PDF text-layer probe so a second prepare() call does not re-invoke pdftotext", async () => {
		let pdftotextCalls = 0;
		const deps = {
			runPdftotext: () => {
				pdftotextCalls++;
				return "meaningful receipt text here".repeat(2);
			},
		};
		const source = { file: "receipt.pdf", bytes: fakePdfBytes() };
		await prepare(source, "raw", cacheDir, deps);
		await prepare(source, "downscale-fit", cacheDir, deps);
		expect(pdftotextCalls).toBe(1);
	});
});
