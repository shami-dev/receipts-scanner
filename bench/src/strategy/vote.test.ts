import { describe, expect, it } from "vitest";
import type { CanonicalReceipt } from "../schema";
import { syntheticLine, syntheticReceipt } from "../score/fixtures";
import {
	clusterLines,
	countDisagreements,
	majorityObject,
	majorityThreshold,
	type VoteCandidate,
	voteReceipt,
} from "./vote";

const convention = "gross-and-discount" as const;

function candidates(...receipts: CanonicalReceipt[]): VoteCandidate[] {
	return receipts.map((receipt, candidate) => ({ candidate, receipt }));
}

function threeLines(): CanonicalReceipt {
	return syntheticReceipt([
		syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
		syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 200 }),
		syntheticLine({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
	]);
}

describe("majorityThreshold", () => {
	it("is a strict majority", () => {
		expect(majorityThreshold(3)).toBe(2);
		expect(majorityThreshold(2)).toBe(2);
		expect(majorityThreshold(1)).toBe(1);
	});
});

describe("majorityObject", () => {
	it("takes the value the majority returned", () => {
		expect(
			majorityObject([{ price: 100 }, { price: 100 }, { price: 250 }]),
		).toEqual({ price: 100 });
	});

	it("breaks a tie on the earliest candidate", () => {
		expect(majorityObject([{ price: 100 }, { price: 250 }])).toEqual({
			price: 100,
		});
	});

	it("lets absence outvote a value, and drops the key when it wins", () => {
		expect(majorityObject([{ ean: "1" }, {}, {}])).toEqual({});
	});

	it("lets a value outvote absence", () => {
		expect(majorityObject([{ ean: "1" }, { ean: "1" }, {}])).toEqual({
			ean: "1",
		});
	});
});

describe("clusterLines", () => {
	it("puts every candidate's reading of the same line in one cluster", () => {
		const clusters = clusterLines(
			candidates(threeLines(), threeLines(), threeLines()),
			convention,
		);
		expect(clusters).toHaveLength(3);
		expect(clusters.map((cluster) => cluster.members.length)).toEqual([
			3, 3, 3,
		]);
	});

	it("matches a line across candidates despite a small misread price", () => {
		const misread = syntheticReceipt([
			syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
			syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 210 }),
			syntheticLine({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
		]);
		const clusters = clusterLines(
			candidates(threeLines(), misread),
			convention,
		);
		expect(clusters).toHaveLength(3);
		expect(clusters.every((cluster) => cluster.members.length === 2)).toBe(
			true,
		);
	});

	it("gives a line only one candidate saw its own cluster", () => {
		const extra = syntheticReceipt([
			syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
			syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 200 }),
			syntheticLine({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
			syntheticLine({ rawName: "PRODUTO DELTA", grossPriceCents: 400 }),
		]);
		const clusters = clusterLines(candidates(threeLines(), extra), convention);
		expect(clusters).toHaveLength(4);
		expect(clusters[3].members).toHaveLength(1);
	});
});

describe("voteReceipt", () => {
	it("keeps a line two of three candidates saw and drops one only one saw", () => {
		const withHallucination = syntheticReceipt([
			syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
			syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 200 }),
			syntheticLine({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
			syntheticLine({ rawName: "PRODUTO INVENTADO", grossPriceCents: 999 }),
		]);
		const vote = voteReceipt(
			candidates(threeLines(), threeLines(), withHallucination),
			convention,
		);

		expect(vote.receipt?.items.map((item) => item.rawName)).toEqual([
			"PRODUTO ALFA",
			"PRODUTO BETA",
			"PRODUTO GAMA",
		]);
		expect(vote.lines).toBe(3);
		expect(vote.unanimousLines).toBe(3);
	});

	it("recovers a line the first candidate dropped but the other two read", () => {
		const dropped = syntheticReceipt([
			syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
			syntheticLine({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
		]);
		const vote = voteReceipt(
			candidates(dropped, threeLines(), threeLines()),
			convention,
		);

		expect(vote.receipt?.items.map((item) => item.rawName)).toContain(
			"PRODUTO BETA",
		);
		expect(vote.lines).toBe(3);
		// The recovered line was not in every candidate, so it is not unanimous.
		expect(vote.unanimousLines).toBe(2);
	});

	it("votes a misread price back to the value two candidates agreed on", () => {
		const misread = syntheticReceipt([
			syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
			syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 260 }),
			syntheticLine({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
		]);
		const vote = voteReceipt(
			candidates(misread, threeLines(), threeLines()),
			convention,
		);

		expect(vote.receipt?.items[1].grossPriceCents).toBe(200);
	});

	it("votes receipt-level fields too", () => {
		const wrongTotal = syntheticReceipt(threeLines().items, {
			totalPaidCents: 999,
		});
		const vote = voteReceipt(
			candidates(wrongTotal, threeLines(), threeLines()),
			convention,
		);

		expect(vote.receipt?.totalPaidCents).toBe(600);
	});

	it("returns no receipt when no line reaches a majority", () => {
		const a = syntheticReceipt([
			syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
		]);
		const b = syntheticReceipt([
			syntheticLine({ rawName: "OUTRA COISA", grossPriceCents: 900 }),
		]);
		const c = syntheticReceipt([
			syntheticLine({ rawName: "TERCEIRA LEITURA", grossPriceCents: 4200 }),
		]);
		const vote = voteReceipt(candidates(a, b, c), convention);

		expect(vote.receipt).toBeNull();
		expect(vote.reason).toContain("schema-valid");
	});

	it("returns the single candidate's own reading when only one voted", () => {
		const only = threeLines();
		const vote = voteReceipt(candidates(only), convention);
		expect(vote.receipt).toEqual(only);
	});
});

describe("countDisagreements", () => {
	it("is zero for two identical readings", () => {
		expect(countDisagreements(threeLines(), threeLines(), convention)).toBe(0);
	});

	it("counts a differing line and a differing receipt field", () => {
		const other = syntheticReceipt(
			[
				syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
				syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 210 }),
				syntheticLine({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
			],
			{ totalPaidCents: 610 },
		);
		expect(countDisagreements(threeLines(), other, convention)).toBe(2);
	});

	it("counts a line only one side has", () => {
		const shorter = syntheticReceipt(
			[
				syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
				syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 200 }),
			],
			{ totalPaidCents: 600 },
		);
		expect(countDisagreements(threeLines(), shorter, convention)).toBe(1);
	});
});
