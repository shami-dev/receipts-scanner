import { describe, expect, it } from "vitest";
import type { InputClass } from "./input-class";
import type { PrepName } from "./prep";
import {
	type CandidateRun,
	deriveAllClasses,
	deriveClass,
	fallbackMissingRequired,
	tieBandFor,
	UNMEASURED_TIE_BAND,
} from "./routing-derive";
import type { CanonicalReceipt } from "./schema";
import type { ScoredField } from "./score";
import { goldEntry, simpleReceipt } from "./score/fixtures";
import { scoreReceipt } from "./score/receipt";

const options = { discountConvention: "gross-and-discount" as const };

function target(adapter: string, model = "m", prep: PrepName = "raw") {
	return { adapter, model, prep };
}

/**
 * A prediction that drops `dropped` of the receipt's three lines, so a
 * candidate's `lineF1` is dialled directly rather than fished for.
 */
function scoreWith(
	receiptId: string,
	dropped: number,
	extras: { costUsd?: number; latencyMs?: number } = {},
) {
	const gold = goldEntry(receiptId, simpleReceipt());
	const kept = gold.truth.items.slice(0, gold.truth.items.length - dropped);
	const predicted: CanonicalReceipt = { ...gold.truth, items: kept };
	return scoreReceipt(
		gold,
		{
			receipt: predicted,
			costUsd: extras.costUsd,
			latencyMs: extras.latencyMs,
		},
		options,
	);
}

function run(
	runId: string,
	adapter: string,
	scores: ReturnType<typeof scoreWith>[],
	prep: PrepName = "raw",
): CandidateRun {
	return { runId, target: target(adapter, "m", prep), repeats: [scores] };
}

describe("deriveClass coverage", () => {
	it("lists a config that skipped part of the class but refuses to let it win", () => {
		const complete = run("complete", "covers-all", [
			scoreWith("r1", 1, { costUsd: 0.01 }),
			scoreWith("r2", 1, { costUsd: 0.01 }),
		]);
		// Scores only r1 — and scores it perfectly, which is exactly the
		// flattering subset the coverage rule exists to reject.
		const partial = run("partial", "skips-one", [
			scoreWith("r1", 0, { costUsd: 0.01 }),
		]);

		const derived = deriveClass(
			"large-photo",
			["r1", "r2"],
			[complete, partial],
		);

		expect(derived.candidates.map((c) => c.target.adapter)).toContain(
			"skips-one",
		);
		expect(
			derived.candidates.find((c) => c.target.adapter === "skips-one"),
		).toMatchObject({ covered: 1, classSize: 2, eligible: false });
		expect(derived.accuracyWinner?.target.adapter).toBe("covers-all");
		expect(derived.notes.join(" ")).toMatch(/not selectable/);
	});

	it("leaves both winners null when every candidate is partial", () => {
		const partial = run("partial", "skips-one", [scoreWith("r1", 0)]);
		const derived = deriveClass("large-photo", ["r1", "r2"], [partial]);

		expect(derived.accuracyWinner).toBeNull();
		expect(derived.valueWinner).toBeNull();
		// Pins *which* of the two ineligibility messages fires — the coverage
		// one. The schema branch is asserted in the requirements suite below.
		expect(derived.notes.join(" ")).toMatch(/best coverage/);
	});

	it("reports a class no run touched at all", () => {
		const derived = deriveClass("pdf-no-text-layer", [], []);
		expect(derived.candidates).toEqual([]);
		expect(derived.notes.join(" ")).toMatch(/falls back/);
	});

	it("counts the class from the corpus, not from the runs", () => {
		// r3 is in the class but no candidate scored it: the denominator must
		// still be 3, or a universally-skipped receipt would vanish.
		const only = run("only", "a", [scoreWith("r1", 0), scoreWith("r2", 0)]);
		const derived = deriveClass("large-photo", ["r1", "r2", "r3"], [only]);

		expect(derived.classSize).toBe(3);
		expect(derived.candidates[0]?.eligible).toBe(false);
		expect(derived.accuracyWinner).toBeNull();
	});
});

describe("deriveClass ranking", () => {
	it("ranks on lineF1, not on receiptExact", () => {
		const better = run("better", "better", [scoreWith("r1", 1)]);
		const worse = run("worse", "worse", [scoreWith("r1", 2)]);

		const derived = deriveClass("large-photo", ["r1"], [worse, better]);

		// Neither is receiptExact — a drop is never exact — so a receiptExact
		// ranking could not have separated them at all.
		expect(
			derived.candidates.every((c) => c.metrics.receiptExactRate === 0),
		).toBe(true);
		expect(derived.accuracyWinner?.target.adapter).toBe("better");
	});

	it("breaks a tie inside the band on cost, then latency", () => {
		const expensive = run("expensive", "expensive", [
			scoreWith("r1", 0, { costUsd: 0.05, latencyMs: 100 }),
		]);
		const cheap = run("cheap", "cheap", [
			scoreWith("r1", 0, { costUsd: 0.001, latencyMs: 900 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [expensive, cheap]);
		expect(derived.accuracyWinner?.target.adapter).toBe("cheap");

		const slow = run("slow", "slow", [
			scoreWith("r1", 0, { costUsd: 0.001, latencyMs: 900 }),
		]);
		const fast = run("fast", "fast", [
			scoreWith("r1", 0, { costUsd: 0.001, latencyMs: 10 }),
		]);
		expect(
			deriveClass("large-photo", ["r1"], [slow, fast]).accuracyWinner?.target
				.adapter,
		).toBe("fast");
	});

	it("does not let cost overturn a lead wider than the tie band", () => {
		// Three lines: dropping one costs a third of recall, far more than the
		// 2-point band, so the cheap-but-worse config must lose.
		const accurate = run("accurate", "accurate", [
			scoreWith("r1", 0, { costUsd: 0.05 }),
		]);
		const cheapWorse = run("cheap", "cheap", [
			scoreWith("r1", 1, { costUsd: 0.0001 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [accurate, cheapWorse]);
		const gap =
			(derived.candidates[0]?.metrics.lineF1 ?? 0) -
			(derived.candidates[1]?.metrics.lineF1 ?? 0);
		expect(gap).toBeGreaterThan(UNMEASURED_TIE_BAND);
		expect(derived.accuracyWinner?.target.adapter).toBe("accurate");
	});

	it("is deterministic when accuracy, cost and latency all tie", () => {
		const a = run("aaa", "a", [
			scoreWith("r1", 0, { costUsd: 0.01, latencyMs: 5 }),
		]);
		const b = run("bbb", "b", [
			scoreWith("r1", 0, { costUsd: 0.01, latencyMs: 5 }),
		]);

		expect(
			deriveClass("large-photo", ["r1"], [a, b]).accuracyWinner?.runId,
		).toBe("aaa");
		expect(
			deriveClass("large-photo", ["r1"], [b, a]).accuracyWinner?.runId,
		).toBe("aaa");
	});
});

describe("deriveClass value ranking", () => {
	it("prefers a cheaper, less accurate config on lineF1 per dollar", () => {
		const accurate = run("accurate", "accurate", [
			scoreWith("r1", 0, { costUsd: 0.05 }),
		]);
		const cheap = run("cheap", "cheap", [
			scoreWith("r1", 1, { costUsd: 0.001 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [accurate, cheap]);
		expect(derived.accuracyWinner?.target.adapter).toBe("accurate");
		expect(derived.valueWinner?.target.adapter).toBe("cheap");
	});

	it("excludes a config with no recorded cost from the value ranking", () => {
		const unpriced = run("unpriced", "unpriced", [scoreWith("r1", 0)]);
		const priced = run("priced", "priced", [
			scoreWith("r1", 1, { costUsd: 0.01 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [unpriced, priced]);
		expect(derived.accuracyWinner?.target.adapter).toBe("unpriced");
		expect(derived.valueWinner?.target.adapter).toBe("priced");
		expect(derived.notes.join(" ")).toMatch(/no recorded cost/);
	});
});

describe("deriveClass winner margin", () => {
	it("pairs the winner against the runner-up and reports the interval", () => {
		const winner = run("winner", "winner", [
			scoreWith("r1", 0, { costUsd: 0.01 }),
			scoreWith("r2", 0, { costUsd: 0.01 }),
		]);
		const runnerUp = run("runner-up", "runner-up", [
			scoreWith("r1", 2, { costUsd: 0.01 }),
			scoreWith("r2", 2, { costUsd: 0.01 }),
		]);

		const derived = deriveClass(
			"large-photo",
			["r1", "r2"],
			[winner, runnerUp],
		);

		expect(derived.winnerMargin?.runnerUp.adapter).toBe("runner-up");
		expect(derived.winnerMargin?.comparison.meanDiff).toBeGreaterThan(0);
		expect(derived.winnerMargin?.comparison.n).toBe(2);
	});

	it("says so when the lead does not clear its own interval", () => {
		const a = run("a", "a", [scoreWith("r1", 0, { costUsd: 0.001 })]);
		const b = run("b", "b", [scoreWith("r1", 0, { costUsd: 0.01 })]);

		const derived = deriveClass("large-photo", ["r1"], [a, b]);
		expect(derived.winnerMargin?.comparison.meanDiff).toBe(0);
		expect(derived.notes.join(" ")).toMatch(/indistinguishable/);
	});

	it("has no margin to report against a single candidate", () => {
		const only = run("only", "only", [scoreWith("r1", 0, { costUsd: 0.01 })]);
		const derived = deriveClass("large-photo", ["r1"], [only]);

		expect(derived.winnerMargin).toBeNull();
		expect(derived.notes.join(" ")).toMatch(/unopposed/);
	});
});

describe("deriveAllClasses", () => {
	it("derives every class in the membership map, including empty ones", () => {
		const membership = new Map<InputClass, string[]>([
			["large-photo", ["r1"]],
			["small-image", []],
		]);
		const only = run("only", "only", [scoreWith("r1", 0, { costUsd: 0.01 })]);

		const derived = deriveAllClasses(membership, [only]);
		expect(derived.map((d) => d.inputClass)).toEqual([
			"large-photo",
			"small-image",
		]);
		expect(derived[1]?.accuracyWinner).toBeNull();
	});
});

/**
 * Ten receipts of three lines each, `dropped` of them missing one line — a
 * dial fine enough to place three candidates so that each neighbouring pair
 * is inside the 2 pt band and the outer pair is not. That configuration is
 * what makes a tolerance comparator non-transitive.
 */
function tenReceipts(
	dropped: number,
	extras: { costUsd?: number; latencyMs?: number } = {},
) {
	return Array.from({ length: 10 }, (_, i) =>
		scoreWith(`r${i}`, i < dropped ? 1 : 0, extras),
	);
}

const TEN_IDS = Array.from({ length: 10 }, (_, i) => `r${i}`);

function permutations<T>(items: T[]): T[][] {
	if (items.length <= 1) return [items];
	return items.flatMap((item, i) =>
		permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
			item,
			...rest,
		]),
	);
}

describe("tie band selection is transitive", () => {
	// best ~ mid (1.7 pt) and mid ~ worst (1.8 pt), both inside the 2 pt band,
	// while best - worst (3.5 pt) is outside it. Under the old
	// band-inside-the-comparator sort this triple had no consistent order and
	// the winner depended on the order the runs were listed in.
	const best = run("best", "a", tenReceipts(0, { costUsd: 0.09 }));
	const mid = run("mid", "b", tenReceipts(1, { costUsd: 0.02 }));
	const worst = run("worst", "c", tenReceipts(2, { costUsd: 0.001 }));

	it("places the three candidates in the configuration that broke transitivity", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [best, mid, worst]);
		const f1 = new Map(
			derived.candidates.map((c) => [c.runId, c.metrics.lineF1 ?? 0]),
		);
		const bestF1 = f1.get("best") ?? 0;
		const midF1 = f1.get("mid") ?? 0;
		const worstF1 = f1.get("worst") ?? 0;

		expect(bestF1 - midF1).toBeLessThanOrEqual(UNMEASURED_TIE_BAND);
		expect(midF1 - worstF1).toBeLessThanOrEqual(UNMEASURED_TIE_BAND);
		expect(bestF1 - worstF1).toBeGreaterThan(UNMEASURED_TIE_BAND);
	});

	it("picks the same winner for every listing order of the same runs", () => {
		const winners = new Set(
			permutations([best, mid, worst]).map(
				(runs) =>
					deriveClass("large-photo", TEN_IDS, runs).accuracyWinner?.runId,
			),
		);
		expect([...winners]).toEqual(["mid"]);
	});

	it("excludes a candidate outside the band even though it ties the middle one", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [best, mid, worst]);
		// `worst` is the cheapest of the three by 20x, so it would win any
		// ranking that let it into the tied set.
		expect(derived.accuracyWinner?.runId).toBe("mid");
		expect(derived.notes.join(" ")).toContain("wins it on cost");
	});

	it("still names the accuracy runner-up, not the second-cheapest tied config", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [best, mid, worst]);
		expect(derived.winnerMargin?.runnerUp.adapter).toBe("a");
	});
});

function repeated(
	runId: string,
	adapter: string,
	repeats: ReturnType<typeof scoreWith>[][],
): CandidateRun {
	return { runId, target: target(adapter), repeats };
}

describe("tie band is measured from repeat spread", () => {
	it("falls back to the prior, and says so, when nothing was repeated", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [
			run("only", "a", tenReceipts(0, { costUsd: 0.01 })),
		]);
		expect(derived.tieBand).toMatchObject({
			band: UNMEASURED_TIE_BAND,
			source: "unmeasured",
			widestRunId: null,
		});
		expect(derived.notes.join(" ")).toContain("**not measured**");
	});

	it("takes the widest spread across eligible candidates, not the mean", () => {
		// steady swings 0 pt between its repeats; jumpy swings a full line.
		const steady = repeated("steady", "a", [
			tenReceipts(0, { costUsd: 0.01 }),
			tenReceipts(0, { costUsd: 0.01 }),
		]);
		const jumpy = repeated("jumpy", "b", [
			tenReceipts(0, { costUsd: 0.02 }),
			tenReceipts(2, { costUsd: 0.02 }),
		]);

		const derived = deriveClass("large-photo", TEN_IDS, [steady, jumpy]);
		const jumpySpread =
			derived.candidates.find((c) => c.runId === "jumpy")?.lineF1Spread ?? 0;

		expect(derived.tieBand.source).toBe("measured");
		expect(derived.tieBand.widestRunId).toBe("jumpy");
		expect(derived.tieBand.band).toBeCloseTo(jumpySpread, 10);
		expect(derived.tieBand.band).toBeGreaterThan(0);
	});

	it("ignores the spread of a candidate that cannot win the class", () => {
		const covers = repeated("covers", "a", [
			tenReceipts(0, { costUsd: 0.01 }),
			tenReceipts(0, { costUsd: 0.01 }),
		]);
		// Wildly unstable, but it only ever scored one of the ten receipts, so
		// it is not eligible and its noise is not evidence about this class.
		const partial = repeated("partial", "b", [
			[scoreWith("r0", 0, { costUsd: 0.02 })],
			[scoreWith("r0", 2, { costUsd: 0.02 })],
		]);

		const derived = deriveClass("large-photo", TEN_IDS, [covers, partial]);
		// `partial`'s swing is excluded entirely; the only eligible candidate
		// left (`covers`) agreed with itself exactly, which floors the band at
		// the unmeasured prior rather than collapsing it to zero — see
		// "tieBandFor on an exact-zero measured spread" below.
		expect(derived.tieBand.source).toBe("measured-zero");
		expect(derived.tieBand.widestRunId).toBe("covers");
		expect(derived.tieBand.band).toBe(UNMEASURED_TIE_BAND);
	});

	it("computes the band directly from the eligible candidates it is given", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [
			repeated("a", "a", [
				tenReceipts(0, { costUsd: 0.01 }),
				tenReceipts(1, { costUsd: 0.01 }),
			]),
		]);
		const eligible = derived.candidates.filter((c) => c.eligible);
		expect(tieBandFor(eligible)).toEqual(derived.tieBand);
	});
});

describe("a multi-repeat candidate", () => {
	it("reports metrics averaged across repeats rather than the first one", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [
			repeated("swings", "a", [
				tenReceipts(0, { costUsd: 0.01 }),
				tenReceipts(2, { costUsd: 0.01 }),
			]),
		]);
		const candidate = derived.candidates[0];
		const perfect = deriveClass("large-photo", TEN_IDS, [
			run("perfect", "a", tenReceipts(0, { costUsd: 0.01 })),
		]).candidates[0];
		const dropped = deriveClass("large-photo", TEN_IDS, [
			run("dropped", "a", tenReceipts(2, { costUsd: 0.01 })),
		]).candidates[0];

		expect(candidate?.repeats).toBe(2);
		expect(candidate?.metrics.lineF1 ?? 0).toBeCloseTo(
			((perfect?.metrics.lineF1 ?? 0) + (dropped?.metrics.lineF1 ?? 0)) / 2,
			10,
		);
		// Averaged, not pooled: ten receipts scored twice is still ten receipts.
		expect(candidate?.metrics.receipts).toBe(10);
	});

	it("counts coverage from the worst repeat, so one skip loses eligibility", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [
			repeated("mostly", "a", [
				tenReceipts(0, { costUsd: 0.01 }),
				tenReceipts(0, { costUsd: 0.01 }).slice(0, 9),
			]),
		]);
		expect(derived.candidates[0]?.covered).toBe(9);
		expect(derived.candidates[0]?.eligible).toBe(false);
		expect(derived.accuracyWinner).toBe(null);
	});
});

function uniformReceipts(
	droppedEach: number,
	extras: { costUsd?: number; latencyMs?: number } = {},
) {
	return TEN_IDS.map((id) => scoreWith(id, droppedEach, extras));
}

describe("a winner the paired test actually rejects is flagged, not silently frozen", () => {
	it("adds a distinct note when the CI is entirely negative for the winner", () => {
		// A wide anchor's own instability sets a band big enough to tie a
		// clearly-worse-but-cheap config with the clear accuracy leader — the
		// exact shape that let a band-driven pick survive with no per-receipt
		// evidence behind it.
		const dearHigh = run(
			"dear-high",
			"a",
			uniformReceipts(0, { costUsd: 0.05 }),
		);
		const cheapLow = run(
			"cheap-low",
			"b",
			uniformReceipts(1, { costUsd: 0.001 }),
		);
		const jumpyAnchor = repeated("jumpy-anchor", "c", [
			uniformReceipts(0, { costUsd: 0.02 }),
			uniformReceipts(2, { costUsd: 0.02 }),
		]);

		const derived = deriveClass("large-photo", TEN_IDS, [
			dearHigh,
			cheapLow,
			jumpyAnchor,
		]);

		expect(derived.accuracyWinner?.runId).toBe("cheap-low");
		expect(derived.winnerMargin?.runnerUp.adapter).toBe("a");
		const [, high] = derived.winnerMargin?.comparison.ci95 ?? [0, 0];
		expect(high).toBeLessThan(0);
		expect(derived.notes.join(" ")).toContain(
			"the paired test says the runner-up actually beats this winner",
		);
	});

	it("still uses the straddles-zero note, not the rejected-winner one, for a genuine tie", () => {
		const a = run(
			"a",
			"a",
			uniformReceipts(0, { costUsd: 0.01, latencyMs: 5 }),
		);
		const b = run(
			"b",
			"b",
			uniformReceipts(0, { costUsd: 0.01, latencyMs: 5 }),
		);
		const derived = deriveClass("large-photo", TEN_IDS, [a, b]);
		expect(derived.notes.join(" ")).toContain("does not clear its own 95%");
		expect(derived.notes.join(" ")).not.toContain("actually beats this winner");
	});
});

describe("the cost-tiebreak note only fires when cost actually decided it", () => {
	it("does not claim a strict accuracy leader won on cost", () => {
		const topAndCheapest = run(
			"top-and-cheapest",
			"a",
			uniformReceipts(0, { costUsd: 0.01 }),
		);
		const worseAndDearer = run(
			"worse-and-dearer",
			"b",
			uniformReceipts(1, { costUsd: 0.05 }),
		);
		const derived = deriveClass("large-photo", TEN_IDS, [
			topAndCheapest,
			worseAndDearer,
		]);
		expect(derived.accuracyWinner?.runId).toBe("top-and-cheapest");
		expect(derived.notes.join(" ")).not.toContain("wins it on cost");
	});

	it("still claims it when a genuinely tied cheaper config wins", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [
			run("aaa", "a", uniformReceipts(0, { costUsd: 0.05, latencyMs: 5 })),
			run("bbb", "b", uniformReceipts(0, { costUsd: 0.01, latencyMs: 5 })),
		]);
		expect(derived.accuracyWinner?.runId).toBe("bbb");
		expect(derived.notes.join(" ")).toContain("wins it on cost");
	});
});

describe("a repeat that scores none of a class breaks eligibility", () => {
	it("is caught even though it contributes nothing to `scored`", () => {
		const run1 = uniformReceipts(0, { costUsd: 0.01 });
		// One repeat covers the whole class; the other scores a receipt outside
		// it entirely, so its filtered, in-class contribution is empty — the
		// case `scored.every` alone could not see.
		const run2 = [scoreWith("outside-the-class", 0, { costUsd: 0.01 })];
		const derived = deriveClass("large-photo", TEN_IDS, [
			repeated("half-blind", "a", [run1, run2]),
		]);
		expect(derived.candidates[0]?.covered).toBe(0);
		expect(derived.candidates[0]?.eligible).toBe(false);
		expect(derived.accuracyWinner).toBe(null);
	});
});

describe("tieBandFor on an exact-zero measured spread", () => {
	it("floors at the unmeasured prior and says a repeat actually ran", () => {
		const derived = deriveClass("large-photo", TEN_IDS, [
			repeated("steady", "a", [
				uniformReceipts(0, { costUsd: 0.01 }),
				uniformReceipts(0, { costUsd: 0.01 }),
			]),
		]);
		expect(derived.tieBand).toEqual({
			band: UNMEASURED_TIE_BAND,
			source: "measured-zero",
			widestRunId: "steady",
		});
		const note = derived.notes.find((n) => n.startsWith("tie band"));
		expect(note).toContain("zero");
		expect(note).not.toContain("not measured");
	});
});

describe("deriveClass schema requirements", () => {
	/**
	 * A perfect score over a narrower contract — the doc-parser shape. It reads
	 * every receipt of the class and every field it *does* have a slot for,
	 * which is exactly why it must not be ranked against a config graded on
	 * more fields.
	 */
	function narrowRun(
		runId: string,
		adapter: string,
		receiptIds: string[],
		notAttempted: ScoredField[],
	): CandidateRun {
		const scores = receiptIds.map((id) => {
			const gold = goldEntry(id, simpleReceipt());
			return scoreReceipt(
				gold,
				{ receipt: gold.truth, costUsd: 0.001 },
				{ ...options, notAttempted },
			);
		});
		return { runId, target: target(adapter, "m", "raw"), repeats: [scores] };
	}

	it("lists a config that cannot express a required field but refuses to let it win", () => {
		// The narrow config is *more* accurate and cheaper. Under the old rules
		// it took the class; the gate is the whole difference.
		const narrow = narrowRun(
			"narrow",
			"doc-parser",
			["r1", "r2"],
			["taxClass", "storeSection", "ean", "lineKind"],
		);
		const full = run("full", "vision", [
			scoreWith("r1", 1, { costUsd: 0.05 }),
			scoreWith("r2", 1, { costUsd: 0.05 }),
		]);

		const derived = deriveClass("large-photo", ["r1", "r2"], [narrow, full]);

		const listed = derived.candidates.find(
			(c) => c.target.adapter === "doc-parser",
		);
		expect(listed).toBeDefined();
		// Covered the class perfectly, and still not selectable — the two gates
		// have to stay distinguishable or the report blames the wrong thing.
		expect(listed).toMatchObject({ coversClass: true, eligible: false });
		expect(listed?.missingRequired).toEqual([
			"taxClass",
			"ean",
			"storeSection",
			"lineKind",
		]);
		expect(listed?.metrics.lineF1).toBe(1);
		expect(derived.accuracyWinner?.target.adapter).toBe("vision");
		expect(derived.valueWinner?.target.adapter).toBe("vision");
	});

	it("names the fields that disqualified it", () => {
		const derived = deriveClass(
			"large-photo",
			["r1"],
			[
				narrowRun("narrow", "doc-parser", ["r1"], ["lineKind"]),
				run("full", "vision", [scoreWith("r1", 1, { costUsd: 0.05 })]),
			],
		);
		const note = derived.notes.find((n) => n.includes("cannot express"));
		expect(note).toContain("lineKind");
		expect(note).toContain("doc-parser");
	});

	it("catches a net-only adapter through the convention-derived not-attempted pair", () => {
		// `grossPriceCents` / `discountCents` are never declared by the adapter —
		// `notAttemptedFields` adds them from the discount convention. The gate
		// has to see those too, or every doc parser walks straight through it.
		const gold = goldEntry("r1", simpleReceipt());
		const netOnly: CandidateRun = {
			runId: "net-only",
			target: target("net-parser", "m", "raw"),
			repeats: [
				[
					scoreReceipt(
						gold,
						{ receipt: gold.truth, costUsd: 0.001 },
						{ discountConvention: "net-only" },
					),
				],
			],
		};

		const derived = deriveClass("large-photo", ["r1"], [netOnly]);

		expect(derived.candidates[0]?.missingRequired).toEqual([
			"grossPriceCents",
			"discountCents",
		]);
		expect(derived.accuracyWinner).toBeNull();
		expect(derived.notes.join(" ")).toMatch(
			/every candidate covered this class but none can express/,
		);
	});

	it("does not blame coverage when the schema gate is what left one candidate", () => {
		// Three candidates, all at full coverage, two of them narrow. The note
		// used to read "only one candidate covered the whole class" directly
		// under a table of `2/2` rows.
		const derived = deriveClass(
			"large-photo",
			["r1", "r2"],
			[
				narrowRun("narrow-a", "doc-parser-a", ["r1", "r2"], ["lineKind"]),
				narrowRun("narrow-b", "doc-parser-b", ["r1", "r2"], ["ean"]),
				run("full", "vision", [
					scoreWith("r1", 1, { costUsd: 0.05 }),
					scoreWith("r2", 1, { costUsd: 0.05 }),
				]),
			],
		);

		expect(derived.candidates.every((c) => c.coversClass)).toBe(true);
		expect(derived.accuracyWinner?.target.adapter).toBe("vision");
		const unopposed = derived.notes.find((n) => n.includes("unopposed"));
		expect(unopposed).toContain("1 of 3 candidates");
		expect(unopposed).not.toContain("covered the whole class");
		// The coverage note must stay silent — nothing here failed that gate.
		expect(derived.notes.join(" ")).not.toMatch(/incomplete coverage/);
	});

	it("says the tie band is unmeasured because no *eligible* candidate repeated", () => {
		// A repeated-but-narrow candidate prints a spread in the table while
		// setting no band, which read as a flat contradiction before.
		const gold = goldEntry("r1", simpleReceipt());
		const narrowRepeated: CandidateRun = {
			runId: "narrow-repeated",
			target: target("doc-parser", "m", "raw"),
			repeats: [
				[
					scoreReceipt(
						gold,
						{ receipt: gold.truth, costUsd: 0.001 },
						{ ...options, notAttempted: ["lineKind"] },
					),
				],
				[
					scoreReceipt(
						gold,
						{ receipt: gold.truth, costUsd: 0.001 },
						{ ...options, notAttempted: ["lineKind"] },
					),
				],
			],
		};
		const derived = deriveClass(
			"large-photo",
			["r1"],
			[narrowRepeated, run("full", "vision", [scoreWith("r1", 1)])],
		);

		expect(derived.tieBand.source).toBe("unmeasured");
		const band = derived.notes.find((n) => n.startsWith("tie band"));
		expect(band).toContain("no *eligible* candidate");
	});

	it("says a lone candidate scored the class at all, not that it was one of several", () => {
		const derived = deriveClass(
			"large-photo",
			["r1"],
			[run("only", "vision", [scoreWith("r1", 1, { costUsd: 0.05 })])],
		);
		expect(derived.notes.join(" ")).toContain(
			"only one candidate scored this class at all",
		);
	});

	it("says every candidate skipped the class when none is narrow", () => {
		// The third message: no schema problem exists here, and hinting at one
		// sends the reader after the wrong fix.
		const derived = deriveClass(
			"large-photo",
			["r1", "r2"],
			[run("partial", "vision", [scoreWith("r1", 0, { costUsd: 0.05 })])],
		);
		expect(derived.accuracyWinner).toBeNull();
		const note = derived.notes.join(" ");
		expect(note).toContain("every candidate skipped part of this class");
		expect(note).not.toContain("expressed every required field");
	});
	it("leaves a fully-expressive candidate alone", () => {
		const derived = deriveClass(
			"large-photo",
			["r1"],
			[run("full", "vision", [scoreWith("r1", 0, { costUsd: 0.05 })])],
		);
		expect(derived.candidates[0]?.missingRequired).toEqual([]);
		expect(derived.accuracyWinner?.target.adapter).toBe("vision");
	});
});

describe("fallbackMissingRequired", () => {
	const fallbackId = "doc-parser:m:raw";

	it("reads the run, so a run that scored no class member still reports", () => {
		// The hole this closes: deriving the answer from `ClassCandidate`s
		// returns nothing for a run outside every class, which reads exactly
		// like "this fallback expresses everything".
		const gold = goldEntry("elsewhere", simpleReceipt());
		const runs: CandidateRun[] = [
			{
				runId: "narrow",
				target: target("doc-parser", "m", "raw"),
				repeats: [
					[
						scoreReceipt(
							gold,
							{ receipt: gold.truth },
							{ ...options, notAttempted: ["lineKind", "ean"] },
						),
					],
				],
			},
		];
		// Contract order, not alphabetical — `ean` precedes `lineKind` in LINE_FIELDS.
		expect(fallbackMissingRequired(runs, fallbackId)).toEqual([
			"ean",
			"lineKind",
		]);
	});

	it("is empty for a fallback that expresses the whole contract", () => {
		const runs = [run("full", "vision", [scoreWith("r1", 0)])];
		expect(fallbackMissingRequired(runs, "vision:m:raw")).toEqual([]);
	});

	it("is empty when the fallback is not among the runs at all", () => {
		// The CLI already refuses that case upstream; this pins that the helper
		// does not throw if the guard is ever moved or relaxed.
		const runs = [run("full", "vision", [scoreWith("r1", 0)])];
		expect(fallbackMissingRequired(runs, "absent:m:raw")).toEqual([]);
	});
});
