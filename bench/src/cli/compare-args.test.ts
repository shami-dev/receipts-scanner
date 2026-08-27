import { describe, expect, it } from "vitest";
import { lineF1Metric, receiptExactMetric } from "../score";
import { metricExtractor, parseCompareArgs } from "./compare-args";

const base = ["--a", "runA", "--b", "runB"];

describe("parseCompareArgs", () => {
	it("requires both run ids", () => {
		expect(() => parseCompareArgs(["--a", "runA"])).toThrow(/--a .* --b/);
	});

	it("defaults the metric to lineF1", () => {
		expect(parseCompareArgs(base).metric).toBe("lineF1");
	});

	it("round-trips --metric receiptExact", () => {
		expect(parseCompareArgs([...base, "--metric", "receiptExact"]).metric).toBe(
			"receiptExact",
		);
	});

	it("rejects an unknown metric", () => {
		expect(() => parseCompareArgs([...base, "--metric", "storeMatch"])).toThrow(
			/--metric must be one of/,
		);
	});

	it("carries --out and --intersect through", () => {
		const args = parseCompareArgs([...base, "--out", "x.md", "--intersect"]);
		expect(args).toMatchObject({ out: "x.md", intersect: true });
	});
});

describe("metricExtractor", () => {
	it("maps each metric name to a distinct extractor", () => {
		expect(metricExtractor("lineF1")).toBe(lineF1Metric);
		expect(metricExtractor("receiptExact")).toBe(receiptExactMetric);
	});
});
