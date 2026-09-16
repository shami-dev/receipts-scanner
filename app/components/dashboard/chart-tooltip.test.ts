import { describe, expect, it } from "vitest";
import { tooltipAlign } from "./chart-tooltip";

const CENTRE = "left-1/2 -translate-x-1/2";

describe("tooltipAlign", () => {
	it("pins the two columns at each end of a wide chart to their outer edge", () => {
		expect([0, 1, 5, 10, 11].map((i) => tooltipAlign(i, 12))).toEqual([
			"left-0",
			"left-0",
			CENTRE,
			"right-0",
			"right-0",
		]);
		expect([0, 1, 2, 3].map((i) => tooltipAlign(i, 4))).toEqual([
			"left-0",
			"left-0",
			"right-0",
			"right-0",
		]);
	});

	it("centres every tooltip over three columns or fewer", () => {
		expect(tooltipAlign(0, 1)).toBe(CENTRE);
		expect([0, 1].map((i) => tooltipAlign(i, 2))).toEqual([CENTRE, CENTRE]);
		expect([0, 1, 2].map((i) => tooltipAlign(i, 3))).toEqual([
			CENTRE,
			CENTRE,
			CENTRE,
		]);
	});
});
