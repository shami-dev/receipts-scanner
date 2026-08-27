/**
 * `bench compare`'s argument parsing, kept apart from the command itself so
 * the rules can be unit-tested — the same split `run-args.ts` makes from
 * `run.ts`, and for the same reason: importing `compare.ts` would run the
 * comparison.
 */

import {
	lineF1Metric,
	type MetricExtractor,
	receiptExactMetric,
} from "../score";

export const COMPARE_METRICS = ["lineF1", "receiptExact"] as const;
export type CompareMetric = (typeof COMPARE_METRICS)[number];

/**
 * `lineF1` is the default. `receiptExact` sits at 0.0% for nearly every dev
 * config, which is why every committed `compare__*.md` reads
 * `+0.0 pt, CI [+0.0, +0.0]` — the instrument has never once adjudicated
 * anything. `--metric receiptExact` still reproduces those files exactly.
 */
export const DEFAULT_COMPARE_METRIC: CompareMetric = "lineF1";

export type CompareArgs = {
	a: string;
	b: string;
	out?: string;
	metric: CompareMetric;
	/** Score only receipts common to every repeat when a run's repeats disagree on their set. */
	intersect: boolean;
};

export function metricExtractor(metric: CompareMetric): MetricExtractor {
	return metric === "lineF1" ? lineF1Metric : receiptExactMetric;
}

export function parseCompareArgs(argv: string[]): CompareArgs {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};

	const a = get("--a");
	const b = get("--b");
	if (!a || !b) throw new Error("--a <runId> and --b <runId> are required");

	const metric = get("--metric") ?? DEFAULT_COMPARE_METRIC;
	if (!(COMPARE_METRICS as readonly string[]).includes(metric)) {
		throw new Error(
			`--metric must be one of ${COMPARE_METRICS.join(", ")}, got "${metric}"`,
		);
	}

	return {
		a,
		b,
		out: get("--out"),
		metric: metric as CompareMetric,
		intersect: argv.includes("--intersect"),
	};
}
