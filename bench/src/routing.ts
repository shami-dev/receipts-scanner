/**
 * The frozen routing table: which `(adapter, model, prep)` — plus the
 * call-time params that change what that triple *does* — handles which
 * input class, for each of the two objectives the bench plan asks for —
 * best accuracy, and best accuracy per euro.
 *
 * The table is *data*, derived once by `bench derive-routing` from dev-split
 * runs and committed to `bench/routing.json`. Nothing re-derives it at run
 * time. That separation is the whole point of clean-experiment rule 10:
 * choosing the best tool per class using test data is per-subgroup selection
 * bias, and the only way to be sure it did not happen is for the choice to
 * be a file in git, dated and hashed, that predates the test run scoring it.
 *
 * A class the dev split never contained gets **no** measured route. It falls
 * back to the table's declared fallback config, and `resolveRoute` says so —
 * a guess that announces itself, rather than a specialist picked on evidence
 * about some other kind of input.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
	REASONING_EFFORTS,
	type ReasoningEffort,
	VERBOSITY_LEVELS,
	type Verbosity,
} from "./call-params";
import { INPUT_CLASSES, type InputClass } from "./input-class";
import { PREP_NAMES, type PrepName } from "./prep";

export const ROUTING_OBJECTIVES = ["accuracy", "accuracy-per-euro"] as const;
export type RoutingObjective = (typeof ROUTING_OBJECTIVES)[number];

export const ROUTING_TABLE_VERSION = 2;

/**
 * `reasoningEffort` and `verbosity` are part of a target's identity, not
 * decoration: `gpt-5.4-mini` at `medium` and the same snapshot at `high` are
 * different configs with different prices, and the dev shortlist contains
 * exactly that pair. A v1 table could not tell them apart — `derive-routing`
 * saw one `(adapter, model, prep)` twice and refused the derivation — which
 * is what forced version 2.
 *
 * Both stay **optional**, and absent means "do not send the param", never
 * "send the provider default". Every non-OpenAI adapter's targets, and every
 * OpenAI model outside the reasoning-era regex, carry neither key; their ids
 * and their behaviour are byte-identical to v1.
 */
const routeTargetSchema = z
	.object({
		adapter: z.string().min(1),
		model: z.string().min(1),
		prep: z.enum(PREP_NAMES),
		reasoningEffort: z.enum(REASONING_EFFORTS).optional(),
		verbosity: z.enum(VERBOSITY_LEVELS).optional(),
	})
	.strict();

export type RouteTarget = z.infer<typeof routeTargetSchema>;

const objectiveRoutesSchema = z
	.object({
		/** Only classes the derivation split actually contained appear here. */
		routes: z.partialRecord(z.enum(INPUT_CLASSES), routeTargetSchema),
		/** Used for any class with no measured route, and recorded as a fallback wherever it fires. */
		fallback: routeTargetSchema,
	})
	.strict();

export const routingTableSchema = z
	.object({
		version: z.literal(ROUTING_TABLE_VERSION),
		derivedFrom: z
			.object({
				/** Always "dev". A table derived from test is the bias rule 10 exists to prevent. */
				split: z.literal("dev"),
				/** The metric the winner was picked on, recorded so a later reader need not infer it. */
				primaryMetric: z.string().min(1),
				/** Every run id that fed the derivation — the audit trail back to real artifacts. */
				runIds: z.array(z.string().min(1)).min(1),
				corpusHash: z.string().min(1),
				generatedAt: z.string().min(1),
			})
			.strict(),
		objectives: z
			.object({
				accuracy: objectiveRoutesSchema,
				"accuracy-per-euro": objectiveRoutesSchema,
			})
			.strict(),
	})
	.strict();

export type RoutingTable = z.infer<typeof routingTableSchema>;

/** The frozen table itself — committed, unlike anything under `runs/`. */
export const ROUTING_TABLE_PATH = join(
	import.meta.dirname,
	"..",
	"routing.json",
);

export function loadRoutingTable(
	path: string = ROUTING_TABLE_PATH,
): RoutingTable {
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(path, "utf-8"));
	} catch (error) {
		throw new Error(
			`could not read routing table at ${path} — run "bench derive-routing" first (${(error as Error).message})`,
		);
	}
	return parseRoutingTable(raw);
}

export function parseRoutingTable(raw: unknown): RoutingTable {
	// A stale table is the likeliest parse failure and the least obvious one
	// from a zod literal mismatch, so it gets named before the generic path.
	// It is deliberately not migrated in place: the table's whole value is
	// that it was frozen by a dated derivation, and silently upgrading one
	// would produce a v2 file no derivation ever wrote.
	const version = (raw as { version?: unknown })?.version;
	if (typeof version === "number" && version !== ROUTING_TABLE_VERSION) {
		throw new Error(
			`routing table is version ${version}, this bench reads version ${ROUTING_TABLE_VERSION} — re-run "bench derive-routing" to freeze a current one (v2 added reasoningEffort/verbosity to a route target, so a v1 table cannot say which of two efforts a class won)`,
		);
	}

	const result = routingTableSchema.safeParse(raw);
	if (!result.success) {
		const issues = result.error.issues
			.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
			.join("; ");
		throw new Error(`routing table is not valid: ${issues}`);
	}
	return result.data;
}

/**
 * A short fingerprint of the table as committed, recorded in every routed
 * run's manifest. This is what makes "which router produced these numbers"
 * answerable months later, even if the file has since been re-derived.
 */
export function routingTableHash(table: RoutingTable): string {
	return createHash("sha256")
		.update(JSON.stringify(table))
		.digest("hex")
		.slice(0, 12);
}

/**
 * A target's id, and the string `--fallback` accepts. The three positional
 * segments are v1's format unchanged, so every target that sends no call
 * params keeps the id it had; the call params append as named segments
 * (`:effort=medium:verbosity=low`) rather than positionally, because
 * "effort but no verbosity" and "verbosity but no effort" are both real and
 * a bare fourth segment could not tell them apart.
 */
export function formatRouteTarget(target: RouteTarget): string {
	const base = `${target.adapter}:${target.model}:${target.prep}`;
	const effort = target.reasoningEffort
		? `:effort=${target.reasoningEffort}`
		: "";
	const verbosity = target.verbosity ? `:verbosity=${target.verbosity}` : "";
	return `${base}${effort}${verbosity}`;
}

/** `formatRouteTarget`'s inverse, so the id in a report is a string a later run can be given back. */
export function parseRouteTarget(raw: string): RouteTarget {
	const segments = raw.split(":");
	const [adapter, model, prep, ...rest] = segments;
	if (segments.length < 3 || !adapter || !model || !prep) {
		throw new Error(
			`a route target must be "<adapter>:<model>:<prep>" with optional ":effort=<${REASONING_EFFORTS.join("|")}>" and ":verbosity=<${VERBOSITY_LEVELS.join("|")}>", got "${raw}"`,
		);
	}
	if (!(PREP_NAMES as readonly string[]).includes(prep)) {
		throw new Error(
			`route target "${raw}" names prep "${prep}", which must be one of ${PREP_NAMES.join(", ")}`,
		);
	}

	const target: RouteTarget = { adapter, model, prep: prep as PrepName };
	for (const segment of rest) {
		const [key, value] = segment.split("=");
		if (key === "effort") {
			if (!(REASONING_EFFORTS as readonly string[]).includes(value ?? "")) {
				throw new Error(
					`route target "${raw}" sets effort="${value}", which must be one of ${REASONING_EFFORTS.join(", ")}`,
				);
			}
			target.reasoningEffort = value as ReasoningEffort;
		} else if (key === "verbosity") {
			if (!(VERBOSITY_LEVELS as readonly string[]).includes(value ?? "")) {
				throw new Error(
					`route target "${raw}" sets verbosity="${value}", which must be one of ${VERBOSITY_LEVELS.join(", ")}`,
				);
			}
			target.verbosity = value as Verbosity;
		} else {
			throw new Error(
				`route target "${raw}" has unknown segment "${segment}" — only "effort=" and "verbosity=" may follow <adapter>:<model>:<prep>`,
			);
		}
	}
	return target;
}

export type ResolvedRoute = {
	target: RouteTarget;
	/** "measured" — the derivation saw this class; "fallback" — it did not, and this is the table's default. */
	source: "measured" | "fallback";
};

export function resolveRoute(
	table: RoutingTable,
	objective: RoutingObjective,
	inputClass: InputClass,
): ResolvedRoute {
	const objectiveRoutes = table.objectives[objective];
	const measured = objectiveRoutes.routes[inputClass];
	return measured
		? { target: measured, source: "measured" }
		: { target: objectiveRoutes.fallback, source: "fallback" };
}
