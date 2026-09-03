import { describe, expect, it } from "vitest";
import {
	groceryLineBucket,
	nonGroceryReceiptBucket,
	RELEVANCE_BUCKETS,
	type RelevanceLine,
	type RelevanceReceipt,
	splitByRelevance,
} from "~/lib/relevance-buckets";

describe("RELEVANCE_BUCKETS", () => {
	it("lists Groceries first — the dashboard StackedBar splits it from the rest", () => {
		expect(RELEVANCE_BUCKETS[0]).toBe("groceries");
	});
});

describe("nonGroceryReceiptBucket", () => {
	it("routes food-service and confectionery to Food service", () => {
		expect(nonGroceryReceiptBucket("food-service")).toBe("food-service");
		expect(nonGroceryReceiptBucket("confectionery")).toBe("food-service");
	});

	it("routes personal-care to Household", () => {
		expect(nonGroceryReceiptBucket("personal-care")).toBe("household");
	});

	it("routes everything else to Other", () => {
		expect(nonGroceryReceiptBucket("transport")).toBe("other");
		expect(nonGroceryReceiptBucket("department-store")).toBe("other");
		expect(nonGroceryReceiptBucket("variety")).toBe("other");
		expect(nonGroceryReceiptBucket("grocery")).toBe("other");
		expect(nonGroceryReceiptBucket("other")).toBe("other");
	});
});

describe("groceryLineBucket", () => {
	it("routes an unmarked line to Other regardless of category", () => {
		expect(groceryLineBucket(false, "DAIRY")).toBe("other");
		expect(groceryLineBucket(false, null)).toBe("other");
	});

	it("routes cleaning and personal lines to Household", () => {
		expect(groceryLineBucket(true, "CLEANING")).toBe("household");
		expect(groceryLineBucket(true, "PERSONAL")).toBe("household");
	});

	it("routes every other kept line to Groceries", () => {
		expect(groceryLineBucket(true, "DAIRY")).toBe("groceries");
		expect(groceryLineBucket(true, "OTHER")).toBe("groceries");
		expect(groceryLineBucket(true, null)).toBe("groceries");
	});
});

describe("splitByRelevance", () => {
	it("buckets a kept receipt line by line and keeps the remainder as groceries", () => {
		const receipts: RelevanceReceipt[] = [
			{
				id: "r1",
				pantryRelevant: true,
				receiptKind: "grocery",
				totalPaidCents: 5000,
			},
		];
		const lines: RelevanceLine[] = [
			{
				receiptId: "r1",
				pantryRelevant: true,
				categoryId: "DAIRY",
				totalCents: 3000,
			},
			{
				receiptId: "r1",
				pantryRelevant: true,
				categoryId: "CLEANING",
				totalCents: 1200,
			},
			{
				receiptId: "r1",
				pantryRelevant: false,
				categoryId: "OTHER",
				totalCents: 500,
			},
		];

		expect(splitByRelevance(receipts, lines)).toEqual({
			groceries: 3300, // 3000 + 300 unattributed remainder
			"food-service": 0,
			household: 1200,
			other: 500,
		});
	});

	it("buckets an excluded receipt whole, by its kind, ignoring its lines", () => {
		const receipts: RelevanceReceipt[] = [
			{
				id: "r1",
				pantryRelevant: false,
				receiptKind: "food-service",
				totalPaidCents: 4200,
			},
		];
		const lines: RelevanceLine[] = [
			{
				receiptId: "r1",
				pantryRelevant: true,
				categoryId: "DAIRY",
				totalCents: 900,
			},
		];

		expect(splitByRelevance(receipts, lines)).toEqual({
			groceries: 0,
			"food-service": 4200,
			household: 0,
			other: 0,
		});
	});

	it("clamps a receipt whose lines overshoot its total", () => {
		const receipts: RelevanceReceipt[] = [
			{
				id: "r1",
				pantryRelevant: true,
				receiptKind: null,
				totalPaidCents: 1000,
			},
		];
		const lines: RelevanceLine[] = [
			{
				receiptId: "r1",
				pantryRelevant: true,
				categoryId: "DAIRY",
				totalCents: 1500,
			},
		];

		const totals = splitByRelevance(receipts, lines);
		expect(totals.groceries).toBe(1500);
		expect(totals["food-service"]).toBe(0);
		// The remainder clamps at zero rather than going negative, so an
		// overshooting receipt makes the buckets sum above its paid total —
		// the same small discrepancy the spend breakdown already carries.
		const sum = RELEVANCE_BUCKETS.reduce((acc, b) => acc + totals[b], 0);
		expect(sum).toBe(1500);
		expect(sum).toBeGreaterThan(1000);
	});

	it("reconciles: the four buckets sum to the receipt totals", () => {
		const receipts: RelevanceReceipt[] = [
			{
				id: "r1",
				pantryRelevant: true,
				receiptKind: "grocery",
				totalPaidCents: 5000,
			},
			{
				id: "r2",
				pantryRelevant: false,
				receiptKind: "food-service",
				totalPaidCents: 3200,
			},
			{
				id: "r3",
				pantryRelevant: true,
				receiptKind: null,
				totalPaidCents: 1800,
			},
		];
		const lines: RelevanceLine[] = [
			{
				receiptId: "r1",
				pantryRelevant: true,
				categoryId: "DAIRY",
				totalCents: 4000,
			},
			{
				receiptId: "r1",
				pantryRelevant: true,
				categoryId: "PERSONAL",
				totalCents: 700,
			},
			{
				receiptId: "r3",
				pantryRelevant: false,
				categoryId: null,
				totalCents: 200,
			},
		];

		const totals = splitByRelevance(receipts, lines);
		const sum = RELEVANCE_BUCKETS.reduce((acc, b) => acc + totals[b], 0);
		expect(sum).toBe(5000 + 3200 + 1800);
	});

	it("treats a receipt with no lines as all groceries when kept", () => {
		const totals = splitByRelevance(
			[
				{
					id: "r1",
					pantryRelevant: true,
					receiptKind: null,
					totalPaidCents: 2500,
				},
			],
			[],
		);
		expect(totals.groceries).toBe(2500);
	});
});
