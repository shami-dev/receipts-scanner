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

	it("defaults reasoningEffort to null and verbosity to low when omitted", () => {
		const args = parseRunArgs([...base, "--config", "a:b"]);
		expect(args.reasoningEffort).toBeNull();
		expect(args.verbosity).toBe("low");
	});

	it("takes an explicit --reasoning-effort", () => {
		expect(
			parseRunArgs([...base, "--config", "a:b", "--reasoning-effort", "medium"])
				.reasoningEffort,
		).toBe("medium");
	});

	it("takes an explicit --reasoning-effort of high", () => {
		expect(
			parseRunArgs([...base, "--config", "a:b", "--reasoning-effort", "high"])
				.reasoningEffort,
		).toBe("high");
	});

	it("rejects a --reasoning-effort that is not a real level", () => {
		expect(() =>
			parseRunArgs([
				...base,
				"--config",
				"a:b",
				"--reasoning-effort",
				"extreme",
			]),
		).toThrow(/--reasoning-effort must be one of/);
	});

	it("takes an explicit --verbosity", () => {
		expect(
			parseRunArgs([...base, "--config", "a:b", "--verbosity", "high"])
				.verbosity,
		).toBe("high");
	});

	it("rejects a --verbosity that is not a real level", () => {
		expect(() =>
			parseRunArgs([...base, "--config", "a:b", "--verbosity", "loud"]),
		).toThrow(/--verbosity must be one of/);
	});

	it("does not let --reasoning-effort or --verbosity disturb --config's colon splitting", () => {
		const args = parseRunArgs([
			...base,
			"--config",
			"some-adapter:a:b",
			"--reasoning-effort",
			"low",
			"--verbosity",
			"high",
		]);
		expect(args.adapterId).toBe("some-adapter");
		expect(args.model).toBe("a:b");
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

describe("parseRunArgs --strategy", () => {
	const config = ["--config", "openai-vision:gpt-4o-2024-11-20"];

	it("defaults to the single-call control", () => {
		expect(parseRunArgs([...base, ...config]).strategy).toEqual({
			name: "single",
		});
	});

	it("takes each named strategy with its default parameter", () => {
		expect(
			parseRunArgs([...base, ...config, "--strategy", "reconcile-repair"])
				.strategy,
		).toEqual({ name: "reconcile-repair", maxRounds: 2 });
		expect(
			parseRunArgs([...base, ...config, "--strategy", "self-consistency"])
				.strategy,
		).toEqual({ name: "self-consistency", k: 3 });
	});

	it("takes an explicit --rounds and --k", () => {
		expect(
			parseRunArgs([
				...base,
				...config,
				"--strategy",
				"reconcile-repair",
				"--rounds",
				"1",
			]).strategy,
		).toEqual({ name: "reconcile-repair", maxRounds: 1 });
		expect(
			parseRunArgs([
				...base,
				...config,
				"--strategy",
				"self-consistency",
				"--k",
				"5",
			]).strategy,
		).toEqual({ name: "self-consistency", k: 5 });
	});

	it("rejects an unknown strategy and names the alternatives", () => {
		expect(() =>
			parseRunArgs([...base, ...config, "--strategy", "vibes"]),
		).toThrow(/--strategy must be one of/);
	});

	it("rejects a flag that means nothing to the chosen strategy", () => {
		expect(() =>
			parseRunArgs([
				...base,
				...config,
				"--strategy",
				"reconcile-repair",
				"--k",
				"3",
			]),
		).toThrow(/--k means nothing/);
	});

	it("requires --second for arbitration and parses it as a config", () => {
		expect(() =>
			parseRunArgs([...base, ...config, "--strategy", "two-model-arbitrate"]),
		).toThrow(/--second/);
		expect(
			parseRunArgs([
				...base,
				...config,
				"--strategy",
				"two-model-arbitrate",
				"--second",
				"anthropic-vision:claude-opus-4-5-20251101",
			]).strategy,
		).toEqual({
			name: "two-model-arbitrate",
			second: {
				adapter: "anthropic-vision",
				model: "claude-opus-4-5-20251101",
			},
		});
	});

	it("refuses a strategy on a routed run, whose table was frozen over single calls", () => {
		expect(() =>
			parseRunArgs([
				...base,
				"--config",
				`${ROUTED_ADAPTER_ID}:accuracy`,
				"--strategy",
				"self-consistency",
			]),
		).toThrow(/routed run takes no --strategy/);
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
