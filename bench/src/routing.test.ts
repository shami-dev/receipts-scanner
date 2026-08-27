import { describe, expect, it } from "vitest";
import {
	formatRouteTarget,
	parseRouteTarget,
	parseRoutingTable,
	ROUTING_TABLE_VERSION,
	type RoutingTable,
	resolveRoute,
	routingTableHash,
} from "./routing";

const fallback = {
	adapter: "openai-vision",
	model: "gpt-4o-2024-11-20",
	prep: "raw" as const,
};

function tableWith(
	routes: Record<string, { adapter: string; model: string; prep: string }>,
): unknown {
	return {
		version: ROUTING_TABLE_VERSION,
		derivedFrom: {
			split: "dev",
			primaryMetric: "lineF1",
			runIds: ["some-run"],
			corpusHash: "abc123",
			generatedAt: "2026-08-25T00:00:00.000Z",
		},
		objectives: {
			accuracy: { routes, fallback },
			"accuracy-per-euro": { routes: {}, fallback },
		},
	};
}

describe("parseRoutingTable", () => {
	it("accepts a table with a route for only some classes", () => {
		const table = parseRoutingTable(
			tableWith({ "large-photo": { ...fallback, prep: "cropped" } }),
		);
		expect(table.objectives.accuracy.routes["large-photo"]?.prep).toBe(
			"cropped",
		);
		expect(table.objectives.accuracy.routes["small-image"]).toBeUndefined();
	});

	it("rejects a table derived from the test split", () => {
		const raw = tableWith({}) as { derivedFrom: { split: string } };
		raw.derivedFrom.split = "test";
		expect(() => parseRoutingTable(raw)).toThrow(/not valid/);
	});

	it("rejects an unknown input class", () => {
		expect(() =>
			parseRoutingTable(tableWith({ "enormous-photo": fallback })),
		).toThrow(/not valid/);
	});

	it("rejects a prep name that is not a real prep", () => {
		expect(() =>
			parseRoutingTable(
				tableWith({ "large-photo": { ...fallback, prep: "enhance" } }),
			),
		).toThrow(/not valid/);
	});

	it("rejects a table with no fallback", () => {
		const raw = tableWith({}) as {
			objectives: { accuracy: { fallback?: unknown } };
		};
		raw.objectives.accuracy.fallback = undefined;
		expect(() => parseRoutingTable(raw)).toThrow(/not valid/);
	});
});

describe("routingTableHash", () => {
	it("is stable for the same table and different for a changed route", () => {
		const a = parseRoutingTable(tableWith({ "large-photo": fallback }));
		const b = parseRoutingTable(tableWith({ "large-photo": fallback }));
		const c = parseRoutingTable(
			tableWith({ "large-photo": { ...fallback, prep: "cropped" } }),
		);

		expect(routingTableHash(a)).toBe(routingTableHash(b));
		expect(routingTableHash(a)).not.toBe(routingTableHash(c));
	});
});

describe("resolveRoute", () => {
	const table: RoutingTable = parseRoutingTable(
		tableWith({ "large-photo": { ...fallback, prep: "cropped" } }),
	);

	it("returns the measured route for a class the derivation saw", () => {
		expect(resolveRoute(table, "accuracy", "large-photo")).toEqual({
			target: { ...fallback, prep: "cropped" },
			source: "measured",
		});
	});

	it("marks a class with no measured route as a fallback rather than hiding it", () => {
		expect(resolveRoute(table, "accuracy", "pdf-no-text-layer")).toEqual({
			target: fallback,
			source: "fallback",
		});
	});

	it("resolves each objective independently", () => {
		// The value objective in this fixture has no routes at all.
		expect(resolveRoute(table, "accuracy-per-euro", "large-photo").source).toBe(
			"fallback",
		);
	});
});

describe("formatRouteTarget", () => {
	it("renders the same <adapter>:<model>:<prep> id the CLI takes", () => {
		expect(formatRouteTarget(fallback)).toBe(
			"openai-vision:gpt-4o-2024-11-20:raw",
		);
	});
});

describe("route target ids", () => {
	it("leaves a target with no call params in v1's three-segment format", () => {
		const id = formatRouteTarget({
			adapter: "openai-vision",
			model: "gpt-4o-2024-11-20",
			prep: "raw",
		});
		expect(id).toBe("openai-vision:gpt-4o-2024-11-20:raw");
	});

	it("separates two efforts of one snapshot — the duplicate that forced v2", () => {
		const base = {
			adapter: "openai-vision",
			model: "gpt-5.4-mini-2026-03-17",
			prep: "raw" as const,
			verbosity: "low" as const,
		};
		const medium = formatRouteTarget({ ...base, reasoningEffort: "medium" });
		const high = formatRouteTarget({ ...base, reasoningEffort: "high" });

		expect(medium).not.toBe(high);
		expect(medium).toBe(
			"openai-vision:gpt-5.4-mini-2026-03-17:raw:effort=medium:verbosity=low",
		);
	});

	it("round-trips every combination of the two optional params", () => {
		const targets = [
			{ adapter: "a", model: "m", prep: "raw" as const },
			{
				adapter: "a",
				model: "m",
				prep: "raw" as const,
				verbosity: "high" as const,
			},
			{
				adapter: "a",
				model: "m",
				prep: "tiled" as const,
				reasoningEffort: "none" as const,
			},
			{
				adapter: "a",
				model: "m",
				prep: "cropped" as const,
				reasoningEffort: "low" as const,
				verbosity: "medium" as const,
			},
		];
		for (const target of targets) {
			expect(parseRouteTarget(formatRouteTarget(target))).toEqual(target);
		}
	});

	it("rejects a segment it does not understand rather than dropping it", () => {
		expect(() => parseRouteTarget("a:m:raw:temperature=0")).toThrow(
			/unknown segment "temperature=0"/,
		);
		expect(() => parseRouteTarget("a:m:raw:effort=maximum")).toThrow(
			/must be one of none, low, medium, high/,
		);
		expect(() => parseRouteTarget("a:m:nonsense")).toThrow(/names prep/);
		expect(() => parseRouteTarget("a:m")).toThrow(/<adapter>:<model>:<prep>/);
	});
});

describe("table version", () => {
	it("refuses a stale table by name instead of a literal mismatch", () => {
		expect(() => parseRoutingTable({ version: 1 })).toThrow(
			/version 1, this bench reads version 2/,
		);
	});
});
