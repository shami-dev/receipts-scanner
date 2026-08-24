import { describe, expect, it } from "vitest";
import { type PdftotextRunner, probePdfTextLayer } from "./probe-pdf-text";

describe("probePdfTextLayer", () => {
	it("returns the extracted text when it's meaningfully long", () => {
		const runner: PdftotextRunner = () =>
			"CONTINENTE\nLeite Meio Gordo   1,29\nTOTAL   1,29\n";
		expect(probePdfTextLayer(new Uint8Array([1]), runner)).toBe(
			"CONTINENTE\nLeite Meio Gordo   1,29\nTOTAL   1,29\n",
		);
	});

	it("returns null when the output is empty (a pure scan, no text layer)", () => {
		const runner: PdftotextRunner = () => "";
		expect(probePdfTextLayer(new Uint8Array([1]), runner)).toBe(null);
	});

	it("returns null when the output is only whitespace/page-break noise", () => {
		const runner: PdftotextRunner = () => "\n\n\x0c\n   \n";
		expect(probePdfTextLayer(new Uint8Array([1]), runner)).toBe(null);
	});

	it("returns null when non-whitespace content is below the meaningful threshold", () => {
		const runner: PdftotextRunner = () => "pg 3";
		expect(probePdfTextLayer(new Uint8Array([1]), runner)).toBe(null);
	});

	it("invokes pdftotext with -layout, a temp input path, and stdout output", () => {
		const calls: string[][] = [];
		const runner: PdftotextRunner = (args) => {
			calls.push(args);
			return "x".repeat(30);
		};
		probePdfTextLayer(new Uint8Array([1]), runner);

		expect(calls).toHaveLength(1);
		const [args] = calls;
		expect(args[0]).toBe("-layout");
		expect(args[1]).toMatch(/input\.pdf$/);
		expect(args[2]).toBe("-");
	});
});
