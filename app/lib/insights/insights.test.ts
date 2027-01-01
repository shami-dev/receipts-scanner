import { describe, expect, it } from "vitest";
import { subcategoryIdFor } from "~/lib/receipt-taxonomy";
import { buildPeriodView } from "./index";
import { dayOf } from "./period";
import type { Card, CardId, InsightItem, InsightReceipt } from "./types";

const day = (date: string) => dayOf(new Date(date));

const SUBCATEGORY = {
	fruit: subcategoryIdFor("PRODUCE", "Fresh Fruit"),
	poultry: subcategoryIdFor("MEAT_SEAFOOD", "Fresh Poultry"),
	meat: subcategoryIdFor("MEAT_SEAFOOD", "Fresh Meat"),
	household: subcategoryIdFor("OTHER", "Not Food"),
};

function item(
	name: string,
	subcategory: keyof typeof SUBCATEGORY,
	cents: number,
	rest: Partial<InsightItem> = {},
): InsightItem {
	return {
		name,
		printed: name.toUpperCase(),
		subcategoryId: SUBCATEGORY[subcategory],
		isFood: subcategory !== "household",
		packs: 1,
		cents,
		amount: null,
		isLoose: false,
		isUnweighed: false,
		isOffer: false,
		...rest,
	};
}

let made = 0;
function receipt(
	date: string,
	items: InsightItem[],
	rest: Partial<InsightReceipt> = {},
): InsightReceipt {
	made += 1;
	return {
		id: `r${made}`,
		day: day(date),
		at: new Date(date).getTime(),
		store: "Lidl",
		paidCents: items.reduce((sum, { cents }) => sum + cents, 0),
		depositCents: 0,
		items,
		...rest,
	};
}

function viewOf(receipts: InsightReceipt[], key: string, today = "2026-12-20") {
	const sorted = [...receipts].sort((a, b) => a.day - b.day);
	const view = buildPeriodView(sorted, key, day(today));
	if (!view) throw new Error(`Nothing in ${key}`);
	return view;
}

function cardOf<Id extends CardId>(cards: Card[], id: Id) {
	return cards.find(
		(card): card is Extract<Card, { id: Id }> => card.id === id,
	);
}

const grams = (value: number) => ({ amount: { unit: "g" as const, value } });
const bananas = (cents = 100) => item("Bananas", "fruit", cents);

describe("the paper receipt", () => {
	it.each([
		["a whole month", ["2026-11-03"], "2026-11", ""],
		["a month still running", ["2026-12-03"], "2026-12", "1–3 December"],
		[
			"a year still running",
			["2026-01-03", "2026-12-05"],
			"2026",
			"3 Jan to 5 Dec",
		],
		["a whole year", ["2025-01-03", "2025-12-01"], "2025", ""],
		["a year begun late", ["2025-11-19"], "2025", "19 Nov to 31 Dec"],
	])("says which days it covers only for %s", (_, dates, key, span) => {
		const receipts = dates.map((date) => receipt(date, [bananas()]));
		expect(viewOf(receipts, key).slip.span).toBe(span);
	});

	it("says one day as one day", () => {
		const receipts = [receipt("2027-01-01", [bananas()])];
		expect(viewOf(receipts, "2027-01", "2027-01-01").slip.span).toBe(
			"1 January",
		);
		expect(viewOf(receipts, "2027", "2027-01-01").slip.span).toBe("1 Jan");
	});

	it("adds up to what was paid, deposits and discounts included", () => {
		const { slip, sheets } = viewOf(
			[
				receipt(
					"2026-11-03",
					[
						item("Chicken breast", "poultry", 700),
						bananas(200),
						item("Sponges", "household", 300),
					],
					{ paidCents: 1125, depositCents: 25 },
				),
				receipt("2026-11-10", [bananas(500)], { paidCents: 400 }),
			],
			"2026-11",
		);
		expect(slip.total).toBe("€15.25");
		expect(slip.items).toBe("4 items");
		expect(slip.rows.map(({ name, amount }) => [name, amount])).toEqual([
			["Meat and fish", "7.00"],
			["Fruit and veg", "7.00"],
			["Household", "3.00"],
			["Bottle deposits", "0.25"],
			["Discounts", "-2.00"],
		]);
		expect(sheets.groups.groups[0].rows).toHaveLength(5);
	});

	it("draws a month in weeks from Monday to Sunday", () => {
		const { slip } = viewOf(
			[
				receipt("2026-11-01", [bananas(300)]),
				receipt("2026-11-09", [bananas(900)]),
			],
			"2026-11",
		);
		// 1 November 2026 is a Sunday.
		expect(slip.bars.map(({ label }) => label)).toEqual([
			"1",
			"2–8",
			"9–15",
			"16–22",
			"23–29",
			"30",
		]);
		expect(slip.bars.map(({ value }) => value)).toEqual([
			"€3",
			"",
			"€9",
			"",
			"",
			"",
		]);
		expect(slip.bars.findIndex(({ isTop }) => isTop)).toBe(2);
	});

	it("draws a year in months that open", () => {
		const { slip, isYear } = viewOf(
			[
				receipt("2026-02-01", [bananas(300)]),
				receipt("2026-11-09", [bananas(900)]),
			],
			"2026",
		);
		expect(isYear).toBe(true);
		expect(slip.bars).toHaveLength(12);
		expect(slip.bars.flatMap(({ period }) => period ?? [])).toEqual([
			"2026-02",
			"2026-11",
		]);
	});

	it("gives every row a list that exists", () => {
		const { slip, sheets } = viewOf(
			[
				receipt("2026-11-03", [
					bananas(),
					item("Chicken breast", "poultry", 700),
				]),
			],
			"2026-11",
		);
		for (const { sheet } of slip.rows) expect(sheets[sheet]).toBeDefined();
	});
});

describe("the period", () => {
	const receipts = [
		receipt("2025-12-05", [bananas()]),
		receipt("2026-10-05", [bananas()]),
		receipt("2026-12-05", [bananas()]),
	];

	it("steps over months without receipts", () => {
		expect(viewOf(receipts, "2026-10")).toMatchObject({
			prev: "2025-12",
			next: "2026-12",
		});
		expect(viewOf(receipts, "2026")).toMatchObject({
			prev: "2025",
			next: null,
		});
	});

	it("is nothing without receipts, or for a key that is none", () => {
		expect(buildPeriodView(receipts, "2026-11", day("2026-12-20"))).toBeNull();
		expect(buildPeriodView(receipts, "2026-13", day("2026-12-20"))).toBeNull();
	});
});

describe("the cards", () => {
	it("says so when there is little to show, and shows no empty card", () => {
		const { cards } = viewOf(
			[receipt("2026-12-05", [item("Soap", "household", 100)])],
			"2026-12",
		);
		expect(cardOf(cards, "hint")?.says).toBe(
			"More cards appear as receipts add up.",
		);
		expect(cardOf(cards, "meat")).toBeUndefined();
		expect(cardOf(cards, "eggs")).toBeUndefined();
	});

	it("races meat by weight, and by packs once a weight is missing", () => {
		const meat = (chicken: Partial<InsightItem>) =>
			cardOf(
				viewOf(
					[
						receipt("2026-11-03", [
							item("Chicken breast", "poultry", 700, chicken),
							item("Beef mince", "meat", 500, grams(400)),
						]),
						receipt("2026-11-10", [
							item("Beef mince", "meat", 500, grams(400)),
						]),
					],
					"2026-11",
				).cards,
				"meat",
			);
		expect(meat(grams(1500))?.title).toBe("Poultry won by 700 g");
		expect(meat({})?.title).toBe("Red meat won by 1 pack");
	});

	it("sets a year beside the one before it", () => {
		const months = Array.from({ length: 12 }, (_, month) =>
			String(month + 1).padStart(2, "0"),
		);
		const year = (name: string, chicken: number) =>
			months.flatMap((month) =>
				["04", "11", "18", "25"].map((date) =>
					receipt(`${name}-${month}-${date}`, [
						item("Chicken breast", "poultry", 700, grams(chicken)),
						item("Beef mince", "meat", 500, grams(400)),
					]),
				),
			);
		const { cards } = viewOf(
			[...year("2025", 500), ...year("2026", 1000)],
			"2026",
			"2026-12-31",
		);
		expect(cardOf(cards, "meat")).toMatchObject({
			title: "Poultry up 24.0 kg on 2025",
			before: "2025",
		});
	});

	describe("a price", () => {
		const oil = (cents: number, rest: Partial<InsightItem> = {}) =>
			item("Olive oil", "fruit", cents, {
				amount: { unit: "ml", value: 750 },
				...rest,
			});
		const price = (last: InsightReceipt) =>
			cardOf(
				viewOf(
					[
						receipt("2026-09-03", [oil(800)]),
						receipt("2026-10-03", [oil(800)]),
						last,
					],
					"2026-11",
				).cards,
				"price",
			);

		it("is compared for the same thing at the same store", () => {
			expect(price(receipt("2026-11-03", [oil(900)]))).toMatchObject({
				name: "Olive oil",
				price: "€9.00",
				note: "Up €1.00 since October",
			});
		});

		it("is not compared with an offer, another size or another store", () => {
			expect(
				price(receipt("2026-11-03", [oil(500, { isOffer: true })])),
			).toBeUndefined();
			expect(
				price(
					receipt("2026-11-03", [
						oil(1200, { amount: { unit: "ml", value: 1000 } }),
					]),
				),
			).toBeUndefined();
			expect(
				price(receipt("2026-11-03", [oil(900)], { store: "Aldi" })),
			).toBeUndefined();
		});
	});

	it("lists exactly the weeks of a streak that skips empty ones", () => {
		const monthly = ["07-06", "08-03", "09-07", "10-05", "11-02"].map((date) =>
			receipt(`2026-${date}`, [bananas()]),
		);
		const { cards, sheets } = viewOf(monthly, "2026-11");
		expect(cardOf(cards, "streak")?.title).toBe("Bananas, 5 weeks in a row");
		expect(sheets.streak.groups[0].rows).toHaveLength(5);
	});

	it("counts one receipt scanned twice once, and two coffees twice", () => {
		const coffee = (time: string) =>
			receipt(`2026-11-03T${time}Z`, [item("Coffee", "fruit", 120)]);
		expect(
			viewOf([coffee("09:00:00"), coffee("09:00:00")], "2026-11").slip.total,
		).toBe("€1.20");
		expect(
			viewOf([coffee("09:00:00"), coffee("15:00:00")], "2026-11").slip.total,
		).toBe("€2.40");
	});

	it("takes a refund off the money, and counts nothing for it", () => {
		const { slip, cards } = viewOf(
			[
				receipt("2026-11-03", [
					item("Chicken breast", "poultry", 700, grams(500)),
					item("Beef mince", "meat", 500, grams(400)),
				]),
				receipt("2026-11-10", [
					item("Chicken breast", "poultry", 700, grams(500)),
					item("Chicken breast", "poultry", -700, grams(500)),
				]),
			],
			"2026-11",
		);
		expect(slip.rows[0]).toMatchObject({ amount: "12.00" });
		expect(cardOf(cards, "meat")?.title).toBe("Poultry won by 600 g");
	});

	it("counts weeks in a row", () => {
		const weekly = ["05", "12", "19", "26"].map((date) =>
			receipt(`2026-10-${date}`, [bananas()]),
		);
		const { cards } = viewOf(
			[
				...weekly,
				...["02", "09", "16", "23", "30"].map((date) =>
					receipt(`2026-11-${date}`, [bananas()]),
				),
			],
			"2026-11",
		);
		expect(cardOf(cards, "streak")?.title).toBe("Bananas, 9 weeks in a row");
	});

	it("opens a list that exists, and says itself in words", () => {
		const receipts = ["02", "05", "09", "12", "16", "19", "23"].map((date) =>
			receipt(
				`2026-11-${date}`,
				[
					bananas(),
					item("Chicken breast", "poultry", 700, grams(500)),
					item("Beef mince", "meat", 500, grams(400)),
				],
				{ store: Number(date) % 2 ? "Lidl" : "Aldi" },
			),
		);
		const { cards, sheets } = viewOf(receipts, "2026-11");
		expect(cards.map(({ id }) => id)).toEqual(
			expect.arrayContaining(["trips", "stores", "meat", "biggest"]),
		);
		for (const card of cards) {
			expect(card.says, card.id).not.toBe("");
			if (card.id !== "hint") expect(sheets[card.id], card.id).toBeDefined();
		}
	});
});
