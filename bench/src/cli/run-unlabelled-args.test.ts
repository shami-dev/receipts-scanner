import { describe, expect, it } from "vitest";
import { parseRunUnlabelledArgs } from "./run-unlabelled-args";

describe("parseRunUnlabelledArgs", () => {
	it("parses a minimal config with defaults", () => {
		const args = parseRunUnlabelledArgs([
			"--config",
			"openai-vision:gpt-4o-2024-11-20",
		]);
		expect(args).toEqual({
			adapterId: "openai-vision",
			model: "gpt-4o-2024-11-20",
			prep: "raw",
			limit: undefined,
			allowFloating: false,
		});
	});

	it("parses --prep, --limit and --allow-floating", () => {
		const args = parseRunUnlabelledArgs([
			"--config",
			"anthropic-vision:claude-opus-4-5-20251101",
			"--prep",
			"cropped",
			"--limit",
			"50",
			"--allow-floating",
		]);
		expect(args.prep).toBe("cropped");
		expect(args.limit).toBe(50);
		expect(args.allowFloating).toBe(true);
	});

	it("requires --config", () => {
		expect(() => parseRunUnlabelledArgs([])).toThrow(/--config/);
	});

	it("rejects a config with no model", () => {
		expect(() => parseRunUnlabelledArgs(["--config", "openai-vision"])).toThrow(
			/--config/,
		);
	});

	it("rejects the routed meta-config", () => {
		expect(() =>
			parseRunUnlabelledArgs(["--config", "routed:accuracy"]),
		).toThrow(/routed/);
	});

	it("rejects an unknown prep name", () => {
		expect(() =>
			parseRunUnlabelledArgs([
				"--config",
				"openai-vision:gpt-4o",
				"--prep",
				"bogus",
			]),
		).toThrow(/--prep/);
	});

	it("rejects a non-positive --limit", () => {
		expect(() =>
			parseRunUnlabelledArgs([
				"--config",
				"openai-vision:gpt-4o",
				"--limit",
				"0",
			]),
		).toThrow(/--limit/);
	});
});
