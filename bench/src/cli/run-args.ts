/**
 * `bench run`'s argument parsing, kept apart from the command itself so the
 * rules can be unit-tested: importing `run.ts` would execute the run.
 */

import { PREP_NAMES, type PrepName } from "../prep";
import { ROUTING_OBJECTIVES, type RoutingObjective } from "../routing";
import type { SplitName } from "../split";
import {
	DEFAULT_REPAIR_ROUNDS,
	DEFAULT_VOTE_K,
	STRATEGY_NAMES,
	type StrategyName,
	type StrategySpec,
} from "../strategy/types";

export type Args = {
	adapterId: string;
	model: string;
	/** Unset for a routed run, where the table names a prep per receipt. */
	prep: PrepName | null;
	split: SplitName;
	repeat: number;
	allowFloating: boolean;
	/** `{ name: "single" }` unless `--strategy` asked for one of the multi-call strategies. */
	strategy: StrategySpec;
	/** `null` means "don't send the param" — `--reasoning-effort` is opt-in, unlike `verbosity`. */
	reasoningEffort: ReasoningEffort | null;
	/** Defaults to `"low"` — the bench opts into a lower baseline than the API's own `"medium"` default. */
	verbosity: Verbosity;
};

export const ROUTED_ADAPTER_ID = "routed";

export const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export const VERBOSITY_LEVELS = ["low", "medium", "high"] as const;
export type Verbosity = (typeof VERBOSITY_LEVELS)[number];

export function parseObjective(model: string): RoutingObjective {
	if (!(ROUTING_OBJECTIVES as readonly string[]).includes(model)) {
		throw new Error(
			`--config routed:<objective> must be one of ${ROUTING_OBJECTIVES.join(", ")}, got "${model}"`,
		);
	}
	return model as RoutingObjective;
}

function parseConfigPair(
	value: string,
	flag: string,
): {
	adapter: string;
	model: string;
} {
	const [adapter, ...modelParts] = value.split(":");
	const model = modelParts.join(":");
	if (!adapter || !model) {
		throw new Error(`${flag} must be "<adapterId>:<model>", got "${value}"`);
	}
	return { adapter, model };
}

function parsePositiveInt(raw: string, flag: string): number {
	const value = Number.parseInt(raw, 10);
	if (!Number.isInteger(value) || value < 1) {
		throw new Error(`${flag} must be a positive integer, got "${raw}"`);
	}
	return value;
}

function rejectUnusedFlag(
	value: string | undefined,
	flag: string,
	name: StrategyName,
): void {
	if (value !== undefined) {
		throw new Error(`${flag} means nothing to the "${name}" strategy`);
	}
}

/**
 * Shape only. Whether `--k` is a usable vote size and `--rounds` a permitted
 * number of repair rounds is decided once, in `strategy/run.ts`'s
 * `resolveStrategy` — it runs before the first paid call either way, and one
 * copy of a rule cannot drift from the other.
 */
function parseStrategy(
	get: (flag: string) => string | undefined,
	adapterId: string,
): StrategySpec {
	const name = get("--strategy") ?? "single";
	if (!(STRATEGY_NAMES as readonly string[]).includes(name)) {
		throw new Error(
			`--strategy must be one of ${STRATEGY_NAMES.join(", ")}, got "${name}"`,
		);
	}
	const rounds = get("--rounds");
	const k = get("--k");
	const second = get("--second");

	if (name !== "single" && adapterId === ROUTED_ADAPTER_ID) {
		throw new Error(
			`a routed run takes no --strategy: the frozen table was derived from single-call runs, and layering "${name}" on top would score a config the table was never frozen against`,
		);
	}

	switch (name as StrategyName) {
		case "single":
			rejectUnusedFlag(rounds, "--rounds", "single");
			rejectUnusedFlag(k, "--k", "single");
			rejectUnusedFlag(second, "--second", "single");
			return { name: "single" };
		case "reconcile-repair":
			rejectUnusedFlag(k, "--k", "reconcile-repair");
			rejectUnusedFlag(second, "--second", "reconcile-repair");
			return {
				name: "reconcile-repair",
				maxRounds:
					rounds === undefined
						? DEFAULT_REPAIR_ROUNDS
						: parsePositiveInt(rounds, "--rounds"),
			};
		case "self-consistency":
			rejectUnusedFlag(rounds, "--rounds", "self-consistency");
			rejectUnusedFlag(second, "--second", "self-consistency");
			return {
				name: "self-consistency",
				k: k === undefined ? DEFAULT_VOTE_K : parsePositiveInt(k, "--k"),
			};
		case "two-model-arbitrate": {
			rejectUnusedFlag(rounds, "--rounds", "two-model-arbitrate");
			rejectUnusedFlag(k, "--k", "two-model-arbitrate");
			if (!second) {
				throw new Error(
					'--second "<adapterId>:<model>" is required for the two-model-arbitrate strategy',
				);
			}
			return {
				name: "two-model-arbitrate",
				second: parseConfigPair(second, "--second"),
			};
		}
	}
}

export function parseRunArgs(argv: string[]): Args {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};

	const config = get("--config");
	if (!config || !config.includes(":")) {
		throw new Error(
			'--config "<adapterId>:<model>" is required, e.g. --config openai-vision:gpt-4o-2024-11-20',
		);
	}
	const { adapter: adapterId, model } = parseConfigPair(config, "--config");

	const split = get("--split");
	if (split !== "dev" && split !== "test") {
		throw new Error('--split "dev" or "test" is required');
	}

	const prepFlag = get("--prep");
	if (adapterId === ROUTED_ADAPTER_ID && prepFlag !== undefined) {
		throw new Error(
			"a routed run takes no --prep: the frozen routing table picks one per receipt",
		);
	}
	const prep = prepFlag ?? "raw";
	if (!(PREP_NAMES as readonly string[]).includes(prep)) {
		throw new Error(
			`--prep must be one of ${PREP_NAMES.join(", ")}, got "${prep}"`,
		);
	}

	const repeat = parsePositiveInt(get("--repeat") ?? "1", "--repeat");

	const reasoningEffortFlag = get("--reasoning-effort");
	if (
		reasoningEffortFlag !== undefined &&
		!(REASONING_EFFORTS as readonly string[]).includes(reasoningEffortFlag)
	) {
		throw new Error(
			`--reasoning-effort must be one of ${REASONING_EFFORTS.join(", ")}, got "${reasoningEffortFlag}"`,
		);
	}
	const reasoningEffort =
		(reasoningEffortFlag as ReasoningEffort | undefined) ?? null;

	const verbosityFlag = get("--verbosity");
	if (
		verbosityFlag !== undefined &&
		!(VERBOSITY_LEVELS as readonly string[]).includes(verbosityFlag)
	) {
		throw new Error(
			`--verbosity must be one of ${VERBOSITY_LEVELS.join(", ")}, got "${verbosityFlag}"`,
		);
	}
	const verbosity = (verbosityFlag as Verbosity | undefined) ?? "low";

	return {
		adapterId,
		model,
		prep: adapterId === ROUTED_ADAPTER_ID ? null : (prep as PrepName),
		split,
		repeat,
		allowFloating: argv.includes("--allow-floating"),
		strategy: parseStrategy(get, adapterId),
		reasoningEffort,
		verbosity,
	};
}
