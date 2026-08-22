import { describe, expect, it } from "vitest";
import { isPdf } from "./pdf";

function bytes(text: string): Uint8Array {
	return new TextEncoder().encode(text);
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
