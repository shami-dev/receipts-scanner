import { describe, expect, it } from "vitest";
import { parseObjective, parseRunArgs, ROUTED_ADAPTER_ID } from "./run-args";

const base = ["--split", "dev"];

describe("parseRunArgs", () => {
	it("splits a config into adapter and model", () => {
		const args = parseRunArgs([
			...base,
			"--config",
			"openai-vision:gpt-4o-2024-11-20",
		]);
		expect(args).toMatchObject({
			adapterId: "openai-vision",
			model: "gpt-4o-2024-11-20",
			prep: "raw",
			split: "dev",
			repeat: 1,
			allowFloating: false,
		});
	});

	it("keeps a model containing a colon intact", () => {
		// Azure versions by API version: `prebuilt-receipt@2024-11-30` today,
		// but the split must not eat a colon if a model ever carries one.
		const args = parseRunArgs([...base, "--config", "some-adapter:a:b"]);
		expect(args.model).toBe("a:b");
	});

	it("defaults prep to raw and takes an explicit one", () => {
		expect(
			parseRunArgs([...base, "--config", "a:b", "--prep", "cropped"]).prep,
		).toBe("cropped");
	});

	it("rejects a prep that is not a real prep", () => {
		expect(() =>
			parseRunArgs([...base, "--config", "a:b", "--prep", "enhance"]),
		).toThrow(/--prep must be one of/);
	});

	it("requires a split", () => {
		expect(() => parseRunArgs(["--config", "a:b"])).toThrow(/--split/);
		expect(() => parseRunArgs(["--config", "a:b", "--split", "prod"])).toThrow(
			/--split/,
		);
	});

	it("rejects a repeat that is not a positive integer", () => {
		expect(() =>
			parseRunArgs([...base, "--config", "a:b", "--repeat", "0"]),
		).toThrow(/positive integer/);
		expect(() =>
			parseRunArgs([...base, "--config", "a:b", "--repeat", "two"]),
		).toThrow(/positive integer/);
	});
});

describe("parseRunArgs for a routed run", () => {
	it("carries a null prep, because the table picks one per receipt", () => {
		const args = parseRunArgs([
			...base,
			"--config",
			`${ROUTED_ADAPTER_ID}:accuracy`,
		]);
		expect(args).toMatchObject({
			adapterId: ROUTED_ADAPTER_ID,
			model: "accuracy",
			prep: null,
		});
	});

	it("refuses a --prep, rather than silently ignoring it", () => {
		expect(() =>
			parseRunArgs([
				...base,
				"--config",
				`${ROUTED_ADAPTER_ID}:accuracy`,
				"--prep",
				"cropped",
			]),
		).toThrow(/routed run takes no --prep/);
	});
});

describe("parseObjective", () => {
	it("accepts the two declared objectives", () => {
		expect(parseObjective("accuracy")).toBe("accuracy");
		expect(parseObjective("accuracy-per-euro")).toBe("accuracy-per-euro");
	});

	it("rejects anything else and names the alternatives", () => {
		expect(() => parseObjective("cheapest")).toThrow(
			/must be one of accuracy, accuracy-per-euro/,
		);
	});
});
