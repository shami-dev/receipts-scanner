/**
 * `bench run-unlabelled`'s argument parsing, kept apart from the command
 * itself so the rules can be unit-tested — same reason `run-args.ts` exists
 * apart from `run.ts`.
 *
 * Deliberately narrower than `bench run`'s args: no `--split` (the
 * unlabelled directory has no dev/test division), no `--repeat` and no
 * `--strategy` (out of scope for this PR — a single call per receipt), and
 * no `routed` config (the frozen table was derived on, and is only
 * meaningful against, the labelled corpus it was frozen from).
 */

import { PREP_NAMES, type PrepName } from "../prep";
import { ROUTED_ADAPTER_ID } from "./run-args";

export type UnlabelledArgs = {
	adapterId: string;
	model: string;
	prep: PrepName;
	/** Cap on how many unlabelled receipts to run, in listing order. Unset runs every receipt on disk. */
	limit: number | undefined;
	allowFloating: boolean;
};

function parseConfigPair(
	value: string,
	flag: string,
): { adapter: string; model: string } {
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

export function parseRunUnlabelledArgs(argv: string[]): UnlabelledArgs {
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
	if (adapterId === ROUTED_ADAPTER_ID) {
		throw new Error(
			"routed takes no unlabelled corpus — the frozen table is only meaningful against the corpus it was derived from",
		);
	}

	const prep = get("--prep") ?? "raw";
	if (!(PREP_NAMES as readonly string[]).includes(prep)) {
		throw new Error(
			`--prep must be one of ${PREP_NAMES.join(", ")}, got "${prep}"`,
		);
	}

	const limitFlag = get("--limit");

	return {
		adapterId,
		model,
		prep: prep as PrepName,
		limit:
			limitFlag === undefined
				? undefined
				: parsePositiveInt(limitFlag, "--limit"),
		allowFloating: argv.includes("--allow-floating"),
	};
}
