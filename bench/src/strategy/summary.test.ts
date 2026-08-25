import { describe, expect, it } from "vitest";
import { strategyNotes, summarizeStrategyRecords } from "./summary";
import type { StrategyCall, StrategyName, StrategyRecord } from "./types";

function call(model = "fake-model"): StrategyCall {
	return { role: "base", adapter: "fake", model, ok: true };
}

function record(
	name: StrategyName,
	overrides: Partial<StrategyRecord> = {},
): StrategyRecord {
	return {
		name,
		calls: [call()],
		fired: false,
		changed: false,
		note: "",
		...overrides,
	};
}

describe("summarizeStrategyRecords", () => {
	it("counts calls beyond what a single-call run would have made", () => {
		const summary = summarizeStrategyRecords([
			record("reconcile-repair", { calls: [call(), call()], fired: true }),
			record("reconcile-repair"),
			record("reconcile-repair", {
				calls: [call(), call()],
				fired: true,
				changed: true,
			}),
		]);

		expect(summary).toEqual({
			receipts: 3,
			fired: 2,
			changed: 1,
			calls: 5,
			extraCalls: 2,
			callsPerReceipt: 5 / 3,
		});
	});
});

describe("strategyNotes", () => {
	it("says nothing at all for a run with no strategy", () => {
		expect(strategyNotes("single", [])).toEqual([]);
	});

	it("reports the oracle movement and the standing warning for a repair run", () => {
		const notes = strategyNotes("reconcile-repair maxRounds=2", [
			record("reconcile-repair", {
				fired: true,
				changed: true,
				reconcileFailures: { before: 2, after: 0 },
			}),
			record("reconcile-repair", {
				reconcileFailures: { before: 0, after: 0 },
			}),
			record("reconcile-repair", {
				fired: true,
				reconcileFailures: { before: 1, after: 1 },
			}),
		]);

		expect(notes[0]).toContain("fired on 2/3");
		expect(notes[1]).toContain("3 before repair, 1 after");
		expect(notes[1]).toContain("1/2 receipt(s)");
		expect(notes[2]).toContain("not a correct receipt");
	});

	it("reports unanimity for a vote run and flags short-handed votes", () => {
		const notes = strategyNotes("self-consistency k=3", [
			record("self-consistency", {
				calls: [call(), call(), call()],
				fired: true,
				votes: { candidates: 3, lines: 4, unanimousLines: 4 },
			}),
			record("self-consistency", {
				calls: [call(), call(), call()],
				fired: true,
				votes: { candidates: 2, lines: 3, unanimousLines: 1 },
			}),
		]);

		expect(notes[1]).toContain("5/7 kept line(s) were unanimous");
		expect(notes[2]).toContain("1 receipt(s) had fewer candidates than calls");
	});

	it("reports how often two configs disagreed", () => {
		const notes = strategyNotes("two-model-arbitrate second=x:y", [
			record("two-model-arbitrate", {
				calls: [call(), call()],
				disagreements: 0,
			}),
			record("two-model-arbitrate", {
				calls: [call(), call(), call()],
				fired: true,
				changed: true,
				disagreements: 3,
			}),
		]);

		expect(notes[1]).toContain("1/2 receipt(s) (50%)");
		expect(notes[1]).toContain("3 disagreement(s) in total");
	});

	it("never puts receipt text in a note", () => {
		const notes = strategyNotes("reconcile-repair maxRounds=1", [
			record("reconcile-repair", {
				fired: true,
				note: "structural only",
				reconcileFailures: { before: 1, after: 0 },
			}),
		]);
		expect(notes.join(" ")).not.toContain("structural only");
	});
});
