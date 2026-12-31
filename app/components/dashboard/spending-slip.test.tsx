import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildCategoryBreakdown } from "~/lib/category-breakdown";
import type { NoComparison, PeriodComparison } from "~/lib/period-comparison";
import { SpendingSlip } from "./spending-slip";

const DATES = "1–30 Dec 2026";

const COMPARISON: PeriodComparison = {
	kind: "comparison",
	bars: [
		{
			id: "comparison",
			label: "1–30 Nov",
			datesText: "November 2026",
			valueText: "€20.00",
			widthFraction: 1,
			receiptCount: 5,
		},
		{
			id: "selected",
			label: "1–30 Dec",
			datesText: DATES,
			valueText: "€10.00",
			widthFraction: 0.5,
			receiptCount: 3,
		},
	],
	sentence: "€10.00, 50% below the same dates in November",
	counts: "3 receipts so far, 5 by this date in November",
	detail: "1–30 Dec 2026 against November 2026",
	namedBars: false,
	note: null,
};

const ALONE: NoComparison = {
	kind: "alone",
	reason: "No earlier spending to compare with yet",
	reasonGivesDates: false,
	note: null,
};

const row = (categoryId: string, categoryName: string, totalCents: number) => ({
	categoryId,
	categoryName,
	totalCents,
});

function render({
	rows = [row("DAIRY", "Dairy", 700), row("PRODUCE", "Produce", 300)],
	paidCents = 1000,
	spending = COMPARISON,
	receiptCount = 3,
	activeCategoryId = "",
}: {
	rows?: ReturnType<typeof row>[];
	paidCents?: number;
	spending?: PeriodComparison | NoComparison | null;
	receiptCount?: number;
	activeCategoryId?: string;
} = {}) {
	return renderToStaticMarkup(
		<SpendingSlip
			label="December spending"
			totalCents={paidCents}
			receiptCount={receiptCount}
			itemCount={18}
			datesText={DATES}
			spending={spending}
			categories={buildCategoryBreakdown(rows, paidCents).bars}
			activeCategoryId={activeCategoryId}
			onCategoryClick={() => undefined}
		/>,
	);
}

/** The slip's own dates, under the total: printed, or only read out. */
const PRINTED_DATES = `<p class="mt-1 text-slip-muted">${DATES}</p>`;
const READ_DATES = `<p class="sr-only">${DATES}</p>`;

describe("SpendingSlip", () => {
	it("has the comparison's receipt counts and exact dates for a screen reader", () => {
		const html = render();
		expect(html).toContain(COMPARISON.counts);
		expect(html).toContain(COMPARISON.detail);
		expect(html).toContain("November 2026");
	});

	it("prints the dates only where the comparison doesn't", () => {
		expect(render()).toContain(READ_DATES);
		expect(render({ spending: { ...COMPARISON, namedBars: true } })).toContain(
			PRINTED_DATES,
		);
		expect(render({ spending: ALONE })).toContain(PRINTED_DATES);
		expect(
			render({ spending: { ...ALONE, reasonGivesDates: true } }),
		).toContain(READ_DATES);
	});

	it("says there are no receipts, with no categories or counts", () => {
		const html = render({
			rows: [],
			paidCents: 0,
			spending: null,
			receiptCount: 0,
		});
		expect(html).toContain("No receipts in this period");
		expect(html).toContain(PRINTED_DATES);
		expect(html).not.toContain("<li");
		expect(html).not.toContain("0 receipts");
	});

	it("makes a category a button, and the remainder only a row", () => {
		const html = render({ paidCents: 1200, activeCategoryId: "DAIRY" });
		expect(html).toMatch(
			/aria-label="Dairy &amp; Eggs, €7\.00, 58%" aria-pressed="true"/,
		);
		expect(html.match(/<button/g)).toHaveLength(2);
		const remainder = html.slice(html.indexOf("Uncategorised"));
		expect(remainder).toContain('<span class="sr-only">€2.00</span>');
		expect(remainder).not.toContain("<button");
	});

	it("takes off what the items come to over what was paid", () => {
		const html = render({ paidCents: 950 });
		expect(html).toContain("Total spent: €9.50");
		expect(html.slice(html.indexOf("Discounts and refunds"))).toContain(
			'<span aria-hidden="true">-0.50</span>',
		);
		expect(render()).not.toContain("Discounts and refunds");
	});
});
