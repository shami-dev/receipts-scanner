import { describe, expect, it } from "vitest";
import { item, receipt } from "./fixtures";
import { exportMonths, monthLabel, spanOf, withFrom, withTo } from "./months";

const on = (...dates: string[]) =>
	dates.map((date) => receipt(date, [item("Salt", 100)]));

describe("exportMonths", () => {
	it("goes from the first receipt to this month, empty ones included", () => {
		expect(
			exportMonths({
				receipts: on("2026-11-02", "2026-11-30", "2027-01-31"),
				thisMonth: "2027-02",
			}),
		).toEqual([
			{ key: "2026-11", count: 2 },
			{ key: "2026-12", count: 0 },
			{ key: "2027-01", count: 1 },
			{ key: "2027-02", count: 0 },
		]);
	});

	it("reaches a receipt from after this month, and is empty without any", () => {
		const months = exportMonths({
			receipts: on("2027-02-01"),
			thisMonth: "2027-01",
		});
		expect(months.map(({ key }) => key)).toEqual(["2027-01", "2027-02"]);
		expect(exportMonths({ receipts: [], thisMonth: "2027-01" })).toEqual([]);
	});
});

it("leaves the empty months out when a misread date is centuries away", () => {
	const months = exportMonths({
		receipts: on("0309-01-01", "2026-11-02"),
		thisMonth: "2027-01",
	});
	expect(months.map(({ key }) => key)).toEqual([
		"0309-01",
		"2026-11",
		"2027-01",
	]);
});

describe("the months a button stands for", () => {
	const months = exportMonths({
		receipts: on("2025-11-19", "2026-12-28"),
		thisMonth: "2026-12",
	});

	it("are this one, this year's so far, or all", () => {
		expect(spanOf("This month", months, "2026-12")).toEqual({
			from: "2026-12",
			to: "2026-12",
		});
		expect(spanOf("This year", months, "2026-12")).toEqual({
			from: "2026-01",
			to: "2026-12",
		});
		expect(spanOf("All", months, "2026-12")).toEqual({
			from: "2025-11",
			to: "2026-12",
		});
	});

	it("start no earlier than the receipts do", () => {
		const late = exportMonths({
			receipts: on("2026-10-01"),
			thisMonth: "2026-12",
		});
		expect(spanOf("This year", late, "2026-12").from).toBe("2026-10");
	});
});

it("takes the other end along when one passes it", () => {
	const span = { from: "2026-03", to: "2026-05" };
	expect(withFrom(span, "2026-08")).toEqual({ from: "2026-08", to: "2026-08" });
	expect(withTo(span, "2026-01")).toEqual({ from: "2026-01", to: "2026-01" });
	expect(withTo(span, "2026-12")).toEqual({ from: "2026-03", to: "2026-12" });
});

it("names a month", () => {
	expect(monthLabel("2026-12")).toBe("Dec 2026");
});
