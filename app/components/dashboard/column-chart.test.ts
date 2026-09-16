import { describe, expect, it } from "vitest";
import type { TrendSlot } from "~/lib/monthly-trend";
import { bandLabelAlign } from "./column-chart";

const CENTRE = "left-1/2 -translate-x-1/2";
const axis = { wide: null, narrow: null };

function slotsOf(kinds: string): TrendSlot[] {
	return [...kinds].map((kind, i) =>
		kind === "g"
			? { kind: "gap", id: `g${i}`, title: "", buckets: 2, axis }
			: {
					kind: "bucket",
					id: `b${i}`,
					title: "",
					monthLabel: "",
					valueText: "",
					compactValueText: "",
					heightFraction: 0,
					inProgress: false,
					axis,
					receiptCount: 0,
					receiptsHref: null,
				},
	);
}

describe("bandLabelAlign", () => {
	const twelve = slotsOf("bbbbbbbbbbbb");
	const one = (i: number) => bandLabelAlign(twelve, { start: i, end: i });

	it("centres a one-month band mid-chart", () => {
		expect([3, 5, 8].map(one)).toEqual([CENTRE, CENTRE, CENTRE]);
	});

	it("pins a one-month band at either end to its outer edge", () => {
		expect(one(0)).toBe("left-1");
		expect(one(11)).toBe("right-1");
	});

	it("pins the next band in only on a phone", () => {
		expect(one(1)).toBe("left-1 sm:left-1/2 sm:-translate-x-1/2");
		expect(one(10)).toBe(
			"right-1 sm:right-auto sm:left-1/2 sm:-translate-x-1/2",
		);
	});

	it("centres a wide band that reaches an end", () => {
		expect(bandLabelAlign(twelve, { start: 8, end: 11 })).toBe(CENTRE);
	});

	it("weighs a fold as less than a column", () => {
		// Counted as a whole slot, the fold would put this band's centre at
		// 1.5/8 (centred); at 0.6 of one it is 1.1/7.6, inside the phone's 15%.
		expect(bandLabelAlign(slotsOf("gbbbbbbb"), { start: 1, end: 1 })).toBe(
			"left-1 sm:left-1/2 sm:-translate-x-1/2",
		);
	});
});
