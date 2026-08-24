import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeHeicToJpeg, type SipsRunner } from "./decode-heic";

/**
 * A fake `sips` that copies whatever bytes it was given into the requested
 * output path, so the round-trip (write temp input, invoke sips, read temp
 * output) is exercised without needing `sips` installed — it's macOS-only
 * and the bench CI job runs on Linux.
 */
function fakeSips(outputBytes: Uint8Array): SipsRunner {
	return (args) => {
		const outPath = args[args.length - 1];
		writeFileSync(outPath, outputBytes);
	};
}

describe("decodeHeicToJpeg", () => {
	it("returns the injected runner's output bytes", () => {
		const jpegLike = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
		const result = decodeHeicToJpeg(
			new Uint8Array([1, 2, 3]),
			fakeSips(jpegLike),
		);
		expect(result).toEqual(Buffer.from(jpegLike));
	});

	it("invokes sips with the -s format jpeg conversion and an --out path", () => {
		const calls: string[][] = [];
		const runner: SipsRunner = (args) => {
			calls.push(args);
			writeFileSync(args[args.length - 1], new Uint8Array([0]));
		};
		decodeHeicToJpeg(new Uint8Array([1]), runner);

		expect(calls).toHaveLength(1);
		const [args] = calls;
		expect(args.slice(0, 3)).toEqual(["-s", "format", "jpeg"]);
		expect(args[3]).toMatch(/input\.heic$/);
		expect(args[4]).toBe("--out");
		expect(args[5]).toMatch(/output\.jpg$/);
	});

	it("writes the source bytes to the temp input file the runner sees", () => {
		const source = new Uint8Array([9, 9, 9, 9]);
		let inputBytesSeen: Buffer | null = null;
		const runner: SipsRunner = (args) => {
			// Must read inside the runner: the temp dir is removed once
			// decodeHeicToJpeg returns.
			inputBytesSeen = readFileSync(args[3]);
			writeFileSync(args[args.length - 1], new Uint8Array([0]));
		};
		decodeHeicToJpeg(source, runner);
		expect(inputBytesSeen).toEqual(Buffer.from(source));
	});
});
