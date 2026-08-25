import { describe, expect, it } from "vitest";
import {
	DETECTABLE_FILE_TYPES,
	detectFileType,
	EXTENSION_BY_TYPE,
	isHeic,
	isJpeg,
	isPdf,
	isPng,
	MIME_TYPE_BY_TYPE,
	RESOURCE_TYPE_BY_TYPE,
} from "./file-type";

function bytes(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

/** A minimal `ftyp` box: 4-byte size, "ftyp", then the given 4-byte brand. */
function ftypBox(brand: string): Uint8Array {
	return new Uint8Array([
		0x00,
		0x00,
		0x00,
		0x18,
		0x66,
		0x74,
		0x79,
		0x70,
		...new TextEncoder().encode(brand),
	]);
}

describe("isPdf", () => {
	it("accepts a file starting with the PDF header", () => {
		expect(isPdf(bytes("%PDF-1.7\n%âãÏÓ\n1 0 obj"))).toBe(true);
	});

	it("accepts every header version", () => {
		for (const version of ["1.0", "1.4", "1.7", "2.0"]) {
			expect(isPdf(bytes(`%PDF-${version}\n`))).toBe(true);
		}
	});

	it("tolerates leading junk within the first kilobyte", () => {
		expect(isPdf(bytes(`${"\n".repeat(500)}%PDF-1.4\n`))).toBe(true);
	});

	it("rejects a header pushed past the first kilobyte", () => {
		expect(isPdf(bytes(`${"a".repeat(2000)}%PDF-1.4\n`))).toBe(false);
	});

	it("rejects a text file renamed to .pdf", () => {
		expect(isPdf(bytes("Dear reviewer, this is plainly not a PDF.\n"))).toBe(
			false,
		);
	});

	it("rejects other formats that pass a MIME-type check", () => {
		// PNG and ZIP: what an attacker reaches for after `.pdf` stops working.
		expect(isPdf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe(
			false,
		);
		expect(isPdf(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(false);
	});

	it("rejects a file that only mentions the header in its body", () => {
		expect(isPdf(bytes(`${"x".repeat(1100)}%PDF-1.7`))).toBe(false);
	});

	it("rejects empty and truncated input", () => {
		expect(isPdf(new Uint8Array())).toBe(false);
		expect(isPdf(bytes("%PDF"))).toBe(false);
	});
});

describe("isJpeg", () => {
	it("accepts the JPEG start-of-image marker", () => {
		expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
	});

	it("rejects a PNG", () => {
		expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe(
			false,
		);
	});

	it("rejects empty and truncated input", () => {
		expect(isJpeg(new Uint8Array())).toBe(false);
		expect(isJpeg(new Uint8Array([0xff, 0xd8]))).toBe(false);
	});
});

describe("isPng", () => {
	it("accepts the full 8-byte PNG signature", () => {
		expect(
			isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
		).toBe(true);
	});

	it("rejects a JPEG", () => {
		expect(isPng(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
	});

	it("rejects a truncated signature", () => {
		expect(isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
	});
});

describe("isHeic", () => {
	it("accepts every known HEIC/HEIF major brand", () => {
		for (const brand of ["heic", "heix", "hevc", "hevx", "mif1", "msf1"]) {
			expect(isHeic(ftypBox(brand))).toBe(true);
		}
	});

	it("rejects a non-HEIF major brand in an ftyp box (e.g. an MP4)", () => {
		expect(isHeic(ftypBox("isom"))).toBe(false);
	});

	it("rejects a PDF", () => {
		expect(isHeic(bytes("%PDF-1.7\n"))).toBe(false);
	});

	it("rejects short input that can't hold a brand", () => {
		expect(isHeic(new Uint8Array([0x00, 0x00, 0x00, 0x18]))).toBe(false);
	});
});

describe("detectFileType", () => {
	it("identifies each supported format", () => {
		expect(detectFileType(bytes("%PDF-1.7\n"))).toBe("pdf");
		expect(detectFileType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(
			"jpeg",
		);
		expect(
			detectFileType(
				new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			),
		).toBe("png");
		expect(detectFileType(ftypBox("heic"))).toBe("heic");
	});

	it("returns null for an unrecognized format", () => {
		expect(detectFileType(bytes("Dear reviewer, not a receipt.\n"))).toBe(null);
	});
});

describe("format maps", () => {
	it("cover every detectable file type", () => {
		for (const type of DETECTABLE_FILE_TYPES) {
			expect(EXTENSION_BY_TYPE[type]).toBeTruthy();
			expect(MIME_TYPE_BY_TYPE[type]).toBeTruthy();
			expect(RESOURCE_TYPE_BY_TYPE[type]).toBeTruthy();
		}
	});

	it("only treats PDF as a raw Cloudinary resource", () => {
		expect(RESOURCE_TYPE_BY_TYPE.pdf).toBe("raw");
		expect(RESOURCE_TYPE_BY_TYPE.jpeg).toBe("image");
		expect(RESOURCE_TYPE_BY_TYPE.png).toBe("image");
		expect(RESOURCE_TYPE_BY_TYPE.heic).toBe("image");
	});
});
