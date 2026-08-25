/**
 * The frozen routing table: which `(adapter, model, prep)` handles which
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
import { INPUT_CLASSES, type InputClass } from "./input-class";
import { PREP_NAMES } from "./prep";

export const ROUTING_OBJECTIVES = ["accuracy", "accuracy-per-euro"] as const;
export type RoutingObjective = (typeof ROUTING_OBJECTIVES)[number];

export const ROUTING_TABLE_VERSION = 1;

const routeTargetSchema = z
	.object({
		adapter: z.string().min(1),
		model: z.string().min(1),
		prep: z.enum(PREP_NAMES),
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

export function formatRouteTarget(target: RouteTarget): string {
	return `${target.adapter}:${target.model}:${target.prep}`;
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
