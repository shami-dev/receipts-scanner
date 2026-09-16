import { describe, expect, it } from "vitest";
import type { TrendSlot } from "~/lib/monthly-trend";
import { latestLinkableSlot } from "./by-month-panel";

const axis = { wide: null, narrow: null };

function bucket(
	id: string,
	receiptsHref: string | null,
	receiptCount = 1,
): TrendSlot {
	return {
		kind: "bucket",
		id,
		title: id,
		monthLabel: id,
		valueText: "",
		compactValueText: "",
		heightFraction: 0,
		inProgress: false,
		axis,
		receiptCount,
		receiptsHref,
	};
}

function gap(id: string): TrendSlot {
	return { kind: "gap", id, title: id, buckets: 2, axis };
}

describe("latestLinkableSlot", () => {
	it("returns null for an empty trend", () => {
		expect(latestLinkableSlot([])).toBeNull();
	});

	it("returns null when no slot has receipts", () => {
		const slots = [gap("g0"), bucket("b0", null, 0)];
		expect(latestLinkableSlot(slots)).toBeNull();
	});

	it("picks the latest bucket with receipts, skipping a trailing empty one", () => {
		const slots = [
			bucket("b0", "/receipts?a"),
			bucket("b1", "/receipts?b"),
			bucket("b2", null, 0),
		];
		expect(latestLinkableSlot(slots)?.id).toBe("b1");
	});

	it("skips a trailing gap slot", () => {
		const slots = [bucket("b0", "/receipts?a"), gap("g0")];
		expect(latestLinkableSlot(slots)?.id).toBe("b0");
	});
});
