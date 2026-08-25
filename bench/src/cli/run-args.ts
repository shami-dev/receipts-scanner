/**
 * `bench run`'s argument parsing, kept apart from the command itself so the
 * rules can be unit-tested: importing `run.ts` would execute the run.
 */

import { PREP_NAMES, type PrepName } from "../prep";
import { ROUTING_OBJECTIVES, type RoutingObjective } from "../routing";
import type { SplitName } from "../split";

export type Args = {
	adapterId: string;
	model: string;
	/** Unset for a routed run, where the table names a prep per receipt. */
	prep: PrepName | null;
	split: SplitName;
	repeat: number;
	allowFloating: boolean;
};

export const ROUTED_ADAPTER_ID = "routed";

export function parseObjective(model: string): RoutingObjective {
	if (!(ROUTING_OBJECTIVES as readonly string[]).includes(model)) {
		throw new Error(
			`--config routed:<objective> must be one of ${ROUTING_OBJECTIVES.join(", ")}, got "${model}"`,
		);
	}
	return model as RoutingObjective;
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
	const [adapterId, ...modelParts] = config.split(":");
	const model = modelParts.join(":");
	if (!adapterId || !model) {
		throw new Error(`--config must be "<adapterId>:<model>", got "${config}"`);
	}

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

	const repeatRaw = get("--repeat") ?? "1";
	const repeat = Number.parseInt(repeatRaw, 10);
	if (!Number.isInteger(repeat) || repeat < 1) {
		throw new Error(`--repeat must be a positive integer, got "${repeatRaw}"`);
	}

	return {
		adapterId,
		model,
		prep: adapterId === ROUTED_ADAPTER_ID ? null : (prep as PrepName),
		split,
		repeat,
		allowFloating: argv.includes("--allow-floating"),
	};
}
