import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cacheGet, cacheKey, cacheSet } from "./cache";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bench-cache-test-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("cacheKey", () => {
	it("is deterministic for the same inputs", () => {
		const bytes = new Uint8Array([1, 2, 3]);
		expect(cacheKey(bytes, "raw", "v1")).toBe(cacheKey(bytes, "raw", "v1"));
	});

	it("changes when the source bytes change", () => {
		const a = cacheKey(new Uint8Array([1, 2, 3]), "raw", "v1");
		const b = cacheKey(new Uint8Array([1, 2, 4]), "raw", "v1");
		expect(a).not.toBe(b);
	});

	it("changes when the prep name changes", () => {
		const bytes = new Uint8Array([1, 2, 3]);
		expect(cacheKey(bytes, "raw", "v1")).not.toBe(
			cacheKey(bytes, "downscale-fit", "v1"),
		);
	});

	it("changes when the prep version changes, so a code change invalidates only its own entries", () => {
		const bytes = new Uint8Array([1, 2, 3]);
		expect(cacheKey(bytes, "raw", "v1")).not.toBe(cacheKey(bytes, "raw", "v2"));
	});
});

describe("cacheGet / cacheSet", () => {
	it("returns null on a miss", () => {
		expect(cacheGet("deadbeef", "jpg", dir)).toBe(null);
	});

	it("round-trips bytes written by cacheSet", () => {
		const bytes = new Uint8Array([9, 8, 7, 6]);
		cacheSet("deadbeef", "jpg", bytes, dir);
		expect(cacheGet("deadbeef", "jpg", dir)).toEqual(Buffer.from(bytes));
	});

	it("creates the cache directory on first write", () => {
		const nested = join(dir, "does", "not", "exist", "yet");
		cacheSet("key", "bin", new Uint8Array([1]), nested);
		expect(cacheGet("key", "bin", nested)).toEqual(Buffer.from([1]));
	});

	it("keeps different extensions of the same key separate", () => {
		cacheSet("samekey", "jpg", new Uint8Array([1]), dir);
		cacheSet("samekey", "txt", new Uint8Array([2]), dir);
		expect(cacheGet("samekey", "jpg", dir)).toEqual(Buffer.from([1]));
		expect(cacheGet("samekey", "txt", dir)).toEqual(Buffer.from([2]));
	});
});
