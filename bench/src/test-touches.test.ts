import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { incrementTestTouches } from "./test-touches";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bench-test-touches-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("incrementTestTouches", () => {
	it("starts a fresh config at 1 and creates the file on first touch", () => {
		const path = join(dir, "nested", "touches.json");
		expect(
			incrementTestTouches("openai-vision:gpt-4o-2024-11-20:raw", path),
		).toBe(1);
	});

	it("increments across calls for the same config", () => {
		const path = join(dir, "touches.json");
		const configId = "openai-vision:gpt-4o-2024-11-20:raw";
		incrementTestTouches(configId, path);
		incrementTestTouches(configId, path);
		expect(incrementTestTouches(configId, path)).toBe(3);
	});

	it("tracks separate configs independently", () => {
		const path = join(dir, "touches.json");
		incrementTestTouches("openai-vision:gpt-4o-2024-11-20:raw", path);
		incrementTestTouches("openai-vision:gpt-4o-2024-11-20:raw", path);
		expect(
			incrementTestTouches("pdf-text:gpt-4o-mini-2024-07-18:raw", path),
		).toBe(1);
	});
});
