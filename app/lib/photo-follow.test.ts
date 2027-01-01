import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	afterDrag,
	type BesidePage,
	downTo,
	fitsPaper,
	followAbove,
	followBeside,
	linesAtPrices,
	type PrintHabit,
	printedLines,
	printHabitOf,
	type Stop,
	type StripPage,
} from "~/lib/photo-follow";
import { createReceiptDraft, removeItem } from "~/lib/receipt-draft";

const item = (
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem => ({
	rawName: "KEFIR",
	category: "DAIRY",
	subcategory: "Yogurt",
	productType: "Kefir",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: 100,
	grossPriceCents: 100,
	discountCents: 0,
	totalPriceCents: 100,
	taxClass: "A",
	taxRatePercent: 6,
	pantryRelevant: true,
	...overrides,
});

const draftOf = (items: ExtractedReceiptItem[]) =>
	createReceiptDraft({
		store: { name: "Larkmoor Market", address: null },
		receipt: {
			transactionDate: "2026-12-20",
			totalPaidCents: 100,
			currency: "EUR",
			items,
		},
	});

describe("printedLines", () => {
	const items = [
		item(),
		item({ unit: "kg", quantity: 0.5 }),
		item({ quantity: 2 }),
		item({ discountCents: 20 }),
		item({ quantity: 2, discountCents: 20 }),
	];

	it("counts a line for the name, the amount and the discount", () => {
		const { items: places, total } = printedLines(draftOf(items), "larkmoor");
		// The middle of 1, 2, 2, 2 and 3 lines, one after the other.
		expect([...places.values()]).toEqual([0, 1.5, 3.5, 5.5, 8]);
		expect(total).toBeCloseTo(10.1);
	});

	it("knows the chain that prints the pieces in front of the name", () => {
		const { items: places } = printedLines(draftOf(items), "mercadona");
		expect([...places.values()]).toEqual([0, 1.5, 3, 4.5, 6.5]);
	});

	it("goes by the ids of the scan, which an edit doesn't change", () => {
		const draft = draftOf(items);
		const { items: places } = printedLines(draft, "larkmoor");
		const edited = removeItem(draft, draft.items[1].id);
		expect(places.get(edited.items[1].id)).toBe(3.5);
	});
});

const PAPER = { top: 20, width: 400 };
const KNOWN: PrintHabit = { head: 1, pitch: 0.05, isKnown: true };
const LINE = 20;

/** Rows 62px apart, for lines 20px apart. */
const stopsAt = (first: number, count = 12): Stop[] =>
	Array.from({ length: count }, (_, index) => ({
		key: String(index),
		middle: first + index * 62,
		bottom: first + index * 62 + 31,
		down: downTo(index, PAPER, KNOWN),
	}));

describe("followAbove", () => {
	const page: StripPage = {
		photo: 900,
		frame: 400,
		strip: 150,
		hidden: 0,
		scrolled: 0,
		toGo: 800,
		stops: stopsAt(500),
		open: null,
		line: LINE,
	};

	it("starts at the items, with none of them being read yet", () => {
		const shift = followAbove(page);
		expect(shift.now).toBeNull();
		// The first item is a few lines below the photo's upper edge.
		expect(shift.top + downTo(0, PAPER, KNOWN)).toBeCloseTo(3.6 * LINE);
	});

	it("keeps the row under the strip in view as the items pass", () => {
		for (const scrolled of [350, 420, 500, 600]) {
			const shift = followAbove({
				...page,
				scrolled,
				toGo: 800 - scrolled,
				hidden: 250,
				stops: stopsAt(500 - scrolled),
			});
			expect(shift.now).not.toBeNull();
			const seen = shift.top + shift.down;
			expect(seen).toBeGreaterThan(250);
			expect(seen).toBeLessThan(400);
		}
	});

	it("reaches the last row at the end of the page", () => {
		const shift = followAbove({
			...page,
			scrolled: 800,
			toGo: 0,
			hidden: 250,
			stops: stopsAt(-300),
		});
		expect(shift.now).toBe("11");
	});

	it("goes to the row that is open, wherever the page is", () => {
		const down = downTo(9, PAPER, KNOWN);
		expect(followAbove({ ...page, open: { key: "9", down } })).toMatchObject({
			now: "9",
			down,
		});
	});

	it("never leaves a gap beside a short photo", () => {
		const shift = followAbove({ ...page, photo: 300 });
		expect(shift.top).toBe(50);
	});
});

describe("followBeside", () => {
	const page: BesidePage = {
		photo: 2000,
		frame: 700,
		screen: 900,
		scrolled: 0,
		toGo: 1200,
		stops: stopsAt(200, 30),
		at: null,
	};

	it("shows the first item at the start and the last at the end", () => {
		const start = followBeside(page);
		expect(start.now).toBeNull();
		expect(start.top + downTo(0, PAPER, KNOWN)).toBeGreaterThan(0);
		const end = followBeside({
			...page,
			scrolled: 1200,
			toGo: 0,
			stops: stopsAt(-1000, 30),
		});
		expect(end.down).toBeCloseTo(downTo(29, PAPER, KNOWN));
	});

	it("goes to the row under the pointer", () => {
		const down = downTo(25, PAPER, KNOWN);
		const { top, now } = followBeside({ ...page, at: { key: "25", down } });
		expect(now).toBe("25");
		expect(top + down).toBeCloseTo(700 * 0.42);
	});
});

describe("afterDrag", () => {
	const at = (line: number) => ({
		down: downTo(line, PAPER, KNOWN),
		now: String(line),
	});

	it("puts the store's habit right by as much as it was dragged", () => {
		const habit = afterDrag(-2 * LINE, at(3), PAPER, KNOWN);
		if (habit === null || habit === "look") throw new Error("Not corrected");
		// What was taken for line 3 is two lines further down.
		expect(downTo(3, PAPER, habit)).toBeCloseTo(downTo(5, PAPER, KNOWN));
		expect(habit.pitch).toBe(KNOWN.pitch);
	});

	it("learns the distance between lines from two corrections far apart", () => {
		const first = afterDrag(-LINE, at(0), PAPER, KNOWN);
		if (first === null || first === "look") throw new Error("Not corrected");
		const second = afterDrag(
			-0.4 * LINE,
			{ down: downTo(10, PAPER, first), now: "10" },
			PAPER,
			first,
		);
		if (second === null || second === "look") throw new Error("Not corrected");
		expect(second.pitch).toBeCloseTo(KNOWN.pitch * 1.04);
		// The first correction still holds.
		expect(downTo(0, PAPER, second)).toBeCloseTo(downTo(0, PAPER, first));
	});

	it("ignores a finger that didn't hold still, and a look around", () => {
		expect(afterDrag(2, at(3), PAPER, KNOWN)).toBeNull();
		expect(afterDrag(6 * LINE, at(3), PAPER, KNOWN)).toBe("look");
		// At the top of the page nothing is being read yet.
		expect(afterDrag(LINE, { ...at(0), now: null }, PAPER, KNOWN)).toBe("look");
	});
});

describe("linesAtPrices", () => {
	const habit = printHabitOf("continente");
	const lines = printedLines(draftOf([item(), item(), item()]), "continente");
	const ids = [...lines.items.keys()];
	const row = (middle: number, tall = 0.022) => ({ middle, tall });
	const head = row(0.47);
	// A heading stands between the second item and the third.
	const prices = [row(0.5925), row(0.6256), row(0.7149)];
	const totals = [row(0.787, 0.034), row(0.83), row(0.876, 0.034)];

	it("puts each item at its own price, whatever is printed in between", () => {
		const found = linesAtPrices(lines, [head, ...prices, ...totals], habit);
		expect(found?.items.get(ids[0])).toBeCloseTo(0);
		expect(found?.items.get(ids[1])).toBeCloseTo(1);
		expect(found?.items.get(ids[2])).toBeCloseTo(3.7, 1);
		expect(found?.total).toBeCloseTo(8.6, 1);
	});

	it("finds nothing when there are more or fewer prices than items", () => {
		const fewer = [head, ...prices.slice(1), ...totals];
		const more = [head, ...prices, row(0.748), ...totals];
		expect(linesAtPrices(lines, fewer, habit)).toBeNull();
		expect(linesAtPrices(lines, more, habit)).toBeNull();
		expect(linesAtPrices(lines, [], habit)).toBeNull();
	});
});

describe("fitsPaper", () => {
	const lines = { items: new Map(), total: 20 };
	// The lines end 820px down.

	it("is sure when there is paper left under the total", () => {
		expect(fitsPaper(lines, { ...PAPER, bottom: 1100 }, KNOWN)).toBe(true);
	});

	it("isn't on half a receipt, or with most of the paper left over", () => {
		expect(fitsPaper(lines, { ...PAPER, bottom: 700 }, KNOWN)).toBe(false);
		expect(fitsPaper(lines, { ...PAPER, bottom: 2600 }, KNOWN)).toBe(false);
	});
});

it("starts from a guess at a store it doesn't know", () => {
	expect(printHabitOf("pennywren").isKnown).toBe(false);
	expect(printHabitOf("mercadona").isKnown).toBe(true);
});
