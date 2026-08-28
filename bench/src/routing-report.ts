/**
 * Renders `bench/results/routing.md` — the human-readable half of the frozen
 * routing table. `bench/routing.json` is what the router reads; this is what
 * a reader needs to judge whether the router deserves to be believed, which
 * is mostly a question of how thin the evidence per class is.
 *
 * Same anonymization contract as every other committed report: hashed
 * receipt ids, aggregates only, and the finished string checked against the
 * corpus's own strings by `writeReport` before it lands on disk.
 */

import { INPUT_CLASSES, type InputClass } from "./input-class";
import {
	formatRouteTarget,
	ROUTING_OBJECTIVES,
	type RoutingTable,
	routingTableHash,
} from "./routing";
import type { ClassCandidate, ClassDerivation } from "./routing-derive";
import { PRIMARY_METRIC } from "./routing-derive";

export type ClassCensus = {
	inputClass: InputClass;
	dev: number;
	test: number;
	/** Which gold strata the class's receipts carry — the cross-check that the pixel rule found a real population. */
	strata: { stratum: string; count: number }[];
};

export type RoutingReportInput = {
	table: RoutingTable;
	/** Adapter id -> what that pipeline actually does, read from the registry. */
	pipelines: Readonly<Record<string, string>>;
	derivations: readonly ClassDerivation[];
	census: readonly ClassCensus[];
	classRules: Record<InputClass, string>;
	generatedAt: string;
	gitSha?: string | null;
	notes?: readonly string[];
};

/** Long enough to show the class's character, short enough to stay a summary rather than a corpus listing. */
const MAX_STRATA_LISTED = 5;

function strataSummary(strata: ClassCensus["strata"]): string {
	if (strata.length === 0) return "—";
	const shown = strata
		.slice(0, MAX_STRATA_LISTED)
		.map(({ stratum, count }) => `\`${stratum}\` (${count})`);
	const rest = strata.length - shown.length;
	return rest > 0 ? `${shown.join(", ")}, +${rest} more` : shown.join(", ");
}

/** Cents, not dollars-to-four-places: a routing decision is argued in units a reader can hold. */
function cents(value: number | null | undefined): string {
	return value === null || value === undefined
		? "unknown"
		: `${(value * 100).toFixed(2)}c`;
}

/** What a difference of a fraction of a cent per receipt is worth over a month of ordinary use. */
const RECEIPTS_PER_MONTH = 100;

function pctPoints(value: number): string {
	return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}`;
}

function pct(value: number | null | undefined): string {
	return value === null || value === undefined
		? "—"
		: `${(value * 100).toFixed(1)}%`;
}

function money(value: number | null | undefined): string {
	return value === null || value === undefined ? "—" : `$${value.toFixed(4)}`;
}

function table(header: string[], rows: string[][]): string {
	return [header, header.map(() => "---"), ...rows]
		.map((row) => `| ${row.join(" | ")} |`)
		.join("\n");
}

function candidateRow(
	candidate: ClassCandidate,
	derivation: ClassDerivation,
): string[] {
	const marks = [
		candidate === derivation.accuracyWinner ? "**accuracy**" : null,
		candidate === derivation.valueWinner ? "**value**" : null,
		// The two exclusions are marked apart on purpose: `_partial_` is a
		// config that could not read every receipt, `_narrow_` one that read
		// them and has no slot for part of what the contract asks for. The
		// second is the one whose accuracy column reads high *because* of the
		// exclusion, so a reader must not take it for the first.
		candidate.coversClass ? null : "_partial_",
		candidate.missingRequired.length > 0
			? `_narrow (${candidate.missingRequired.length} field${candidate.missingRequired.length === 1 ? "" : "s"})_`
			: null,
	].filter((m): m is string => m !== null);
	const m = candidate.metrics;
	return [
		`\`${formatRouteTarget(candidate.target)}\``,
		`${candidate.covered}/${candidate.classSize}`,
		pct(m.lineF1),
		candidate.repeats < 2
			? "—"
			: `${((candidate.lineF1Spread ?? 0) * 100).toFixed(1)} (n=${candidate.repeats})`,
		pct(m.receiptExactRate),
		pct(m.droppedLineRate),
		pct(m.reconcilePassRate),
		money(m.costUsdPerReceipt),
		candidate.valuePerUsd === null ? "—" : candidate.valuePerUsd.toFixed(1),
		marks.join(" ") || "",
	];
}

function classSection(
	derivation: ClassDerivation,
	census: ClassCensus | undefined,
	rule: string,
): string {
	const lines = [`### \`${derivation.inputClass}\``, ""];
	lines.push(`- rule: ${rule}`);
	lines.push(
		`- receipts: ${derivation.classSize} dev / ${census?.test ?? 0} test`,
	);
	if (census && census.strata.length > 0) {
		lines.push(`- gold strata present: ${strataSummary(census.strata)}`);
	}
	lines.push("");

	if (derivation.candidates.length === 0) {
		lines.push("No dev run produced a score for this class.", "");
	} else {
		lines.push(
			table(
				[
					"config",
					"coverage",
					"lineF1",
					"spread",
					"receiptExact",
					"dropped",
					"reconcile",
					"cost/receipt",
					"lineF1 per $",
					"",
				],
				derivation.candidates.map((c) => candidateRow(c, derivation)),
			),
			"",
		);
	}

	const accuracy = derivation.accuracyWinner;
	const value = derivation.valueWinner;
	if (accuracy && value && accuracy !== value) {
		const accuracyCost = accuracy.metrics.costUsdPerReceipt;
		const valueCost = value.metrics.costUsdPerReceipt;
		const gap =
			accuracyCost !== null && valueCost !== null
				? accuracyCost - valueCost
				: null;
		lines.push(
			`The two objectives disagree here. Accuracy picks \`${formatRouteTarget(accuracy.target)}\` at ${cents(accuracyCost)}/receipt (${pct(accuracy.metrics.lineF1)} lineF1); value picks \`${formatRouteTarget(value.target)}\` at ${cents(valueCost)} (${pct(value.metrics.lineF1)}).${
				gap === null
					? ""
					: ` The whole argument is ${cents(gap)} a receipt — $${(gap * RECEIPTS_PER_MONTH).toFixed(2)} a month at ${RECEIPTS_PER_MONTH} receipts, which is small enough that accuracy should probably win it.`
			}`,
			"",
		);
	}

	const margin = derivation.winnerMargin;
	if (margin) {
		const { comparison, runnerUp } = margin;
		lines.push(
			`Winner against runner-up \`${formatRouteTarget(runnerUp)}\`, paired on receipt id over per-receipt lineF1: **${pctPoints(comparison.meanDiff)} pt**, 95% CI [${pctPoints(comparison.ci95[0])}, ${pctPoints(comparison.ci95[1])}] pt, n=${comparison.n} (${comparison.wins}W / ${comparison.losses}L / ${comparison.ties}T).`,
			"",
		);
	}

	for (const note of derivation.notes) lines.push(`> ${note}`, "");
	return lines.join("\n");
}

function configRoster(input: RoutingReportInput): string[][] {
	const seen = new Map<string, string>();
	const add = (target: { adapter: string; model: string; prep: string }) => {
		const id = formatRouteTarget(target as never);
		if (!seen.has(id)) {
			seen.set(
				id,
				input.pipelines[target.adapter] ?? "_pipeline not declared_",
			);
		}
	};
	for (const derivation of input.derivations) {
		for (const candidate of derivation.candidates) add(candidate.target);
	}
	for (const objective of ROUTING_OBJECTIVES) {
		add(input.table.objectives[objective].fallback);
	}
	return [...seen.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([id, pipeline]) => [`\`${id}\``, pipeline]);
}

function frozenTableSection(routing: RoutingTable): string {
	const rows: string[][] = [];
	for (const inputClass of INPUT_CLASSES) {
		const cells = ROUTING_OBJECTIVES.map((objective) => {
			const target = routing.objectives[objective].routes[inputClass];
			return target ? `\`${formatRouteTarget(target)}\`` : "_fallback_";
		});
		rows.push([`\`${inputClass}\``, ...cells]);
	}
	rows.push([
		"_fallback_",
		...ROUTING_OBJECTIVES.map(
			(objective) =>
				`\`${formatRouteTarget(routing.objectives[objective].fallback)}\``,
		),
	]);
	return table(["input class", ...ROUTING_OBJECTIVES], rows);
}

export function renderRoutingReport(input: RoutingReportInput): string {
	const { table: routing } = input;
	const censusByClass = new Map(input.census.map((c) => [c.inputClass, c]));

	const sections: (string | null)[] = [
		"# Routing table (Bench A)",
		"",
		"Which extraction config handles which kind of input, derived from the dev",
		"split and **frozen** before any of it touches test. Choosing the best tool",
		"per class using test data is per-subgroup selection bias; the defence is",
		"that this table is a committed file with a fingerprint, and every routed",
		"run records which fingerprint produced it.",
		"",
		"## Provenance",
		"",
		`- table fingerprint: \`${routingTableHash(routing)}\` (version ${routing.version})`,
		`- derived from split: \`${routing.derivedFrom.split}\``,
		`- primary metric: \`${routing.derivedFrom.primaryMetric}\``,
		`- corpus: \`${routing.derivedFrom.corpusHash}\``,
		`- derived at: ${routing.derivedFrom.generatedAt}`,
		input.gitSha ? `- git: \`${input.gitSha}\`` : null,
		`- generated: ${input.generatedAt}`,
		"",
		`Candidate runs (${routing.derivedFrom.runIds.length}):`,
		"",
		...routing.derivedFrom.runIds.map((id) => `- \`${id}\``),
		"",
		"## Selection rules",
		"",
		`- **Primary metric is \`${PRIMARY_METRIC}\`.** A class holds a handful of dev`,
		"  receipts, where `receiptExact` is 0 for nearly every config and cannot",
		"  separate them; `lineF1` pools over lines instead and still discriminates",
		"  at this n. Everything else in the tables below is reported, not ranked on.",
		"- **Full coverage or no win.** A config that skipped part of a class is",
		"  shown with its coverage and marked `_partial_`, and cannot win: ranking it",
		"  on the subset it accepted is the sub-setting bias `bench compare` already",
		"  refuses.",
		"- **Express the contract or no win.** A config whose schema has no slot for",
		"  a field the contract requires is marked `_narrow (N fields)_` with the",
		"  count it cannot express, and cannot win either objective: whatever its",
		"  `lineF1`, it cannot produce what the product needs, and the columns",
		"  beside it (`receiptExact`, `reconcile`, per-field accuracy) are computed",
		"  over a smaller set than its neighbours'. The class notes name the fields.",
		"  It is still run, scored and listed — excluded from selection, not from",
		"  the evidence.",
		`- **Ties, on a measured band.** Candidates within one class's tie band of`,
		`  the best \`${PRIMARY_METRIC}\` are treated as tied and broken on cost, then p50`,
		"  latency, then run id. The band is not a constant: it is the widest",
		"  run-to-run `lineF1` spread any eligible candidate for that class showed",
		"  across its own repeats — the most a config disagreed with *itself* on",
		"  identical inputs. Each class states its own band, and says so when no",
		"  candidate was repeated and the band is a prior rather than a measurement.",
		"- **The `spread` column is `max − min` of a config's per-repeat `lineF1`,**",
		"  with the repeat count beside it. It is a range — not a standard",
		"  deviation, not a confidence interval — and `—` means the config was run",
		"  once, which is an absence of measurement rather than an absence of noise.",
		"- **Value is `lineF1` per dollar.** A ratio will crown a much less accurate",
		"  config that is much cheaper — that is the question, and the absolute",
		"  `lineF1` is in the adjacent column so the trade is visible.",
		"",
		"## Configs in this comparison",
		"",
		"A config id reads `<adapter>:<model>:<prep>`, optionally followed by",
		"`:effort=<level>` and `:verbosity=<level>` where the model takes those",
		"call params — two efforts of one snapshot are two configs at two prices,",
		"not one config listed twice. The base triple is misleading for the two",
		"composite pipelines: their model never sees a pixel, so a cheap model",
		"winning a class there is not the same claim as a cheap model doing vision.",
		"",
		table(["config", "what it actually does"], configRoster(input)),
		"",
		"## Input classes",
		"",
		"Classes are computed from the input alone — file type, text layer, pixel",
		"dimensions — never from a gold file's strata, because a router that needed",
		"labels could not run in production. The gold strata column is the",
		"cross-check that each pixel rule found a real population.",
		"",
		table(
			["input class", "rule", "dev", "test", "gold strata"],
			INPUT_CLASSES.map((inputClass) => {
				const census = censusByClass.get(inputClass);
				return [
					`\`${inputClass}\``,
					input.classRules[inputClass],
					String(census?.dev ?? 0),
					String(census?.test ?? 0),
					strataSummary(census?.strata ?? []),
				];
			}),
		),
		"",
		"## Frozen routes",
		"",
		frozenTableSection(routing),
		"",
		"## Per-class evidence",
		"",
	];

	const body = input.derivations.map((derivation) =>
		classSection(
			derivation,
			censusByClass.get(derivation.inputClass),
			input.classRules[derivation.inputClass],
		),
	);

	const notes = input.notes ?? [];
	const tail =
		notes.length > 0
			? ["## Caveats", "", ...notes.map((n) => `- ${n}`), ""]
			: [];

	return [
		...sections.filter((line): line is string => line !== null),
		...body,
		...tail,
	].join("\n");
}
