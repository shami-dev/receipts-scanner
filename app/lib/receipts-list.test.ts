import { describe, expect, it } from "vitest";
import { dayOf } from "~/lib/insights/period";
import { receiptContext } from "~/lib/receipt-context";
import {
	buildReceiptsList,
	findReceipts,
	type ListedItem,
	type ListedReceipt,
	type ListRequest,
	type ListView,
	searchIdeas,
	searchLabel,
} from "~/lib/receipts-list";
import { readReceiptsSearch } from "~/lib/receipts-search";

const day = (iso: string) => dayOf(new Date(`${iso}T00:00:00Z`));
const TODAY = day("2026-12-31");

function item(overrides: Partial<ListedItem> = {}): ListedItem {
	return {
		name: "Milk",
		printed: "LEITE M/GORDO 1L",
		productTypeId: "pt-milk",
		subcategoryId: "DAIRY:milk-cream",
		cents: 100,
		...overrides,
	} as ListedItem;
}
const bread = item({
	name: "Bread",
	printed: "PAO",
	productTypeId: "pt-bread",
	subcategoryId: "BAKERY:bread",
	cents: 150,
});

let nextId = 0;
function receipt(
	date: string,
	{ items = [item()], ...rest }: Partial<ListedReceipt> = {},
): ListedReceipt {
	nextId += 1;
	const store = rest.store ?? "Pennywren";
	return {
		id: `r${nextId}`,
		day: day(date),
		at: Date.parse(`${date}T12:00:00Z`),
		store,
		storeName: store,
		storeAddress: null,
		paidCents: items.reduce((all, { cents }) => all + cents, 0),
		depositCents: 0,
		items,
		...rest,
	};
}

const ASKED: ListRequest = {
	period: null,
	search: null,
	store: null,
	more: 0,
	openId: null,
};
const searchFor = (query: string) =>
	readReceiptsSearch(new URLSearchParams(query));

function list(
	receipts: ListedReceipt[],
	request: Partial<ListRequest> = {},
): ListView {
	const view = buildReceiptsList(receipts, { ...ASKED, ...request }, TODAY);
	if (view === null) throw new Error("There are no receipts");
	return view;
}

function slipsOf(view: ListView) {
	if (!("slips" in view)) throw new Error(`No slips on a ${view.kind}`);
	return view.slips;
}
const idsOf = (view: ListView) =>
	slipsOf(view).flatMap(({ days }) =>
		days.flatMap(({ trips }) => trips.map(({ id }) => id)),
	);

/** One receipt a day, oldest first, each of a different amount. */
const daily = (month: string, days: number) =>
	Array.from({ length: days }, (_, at) =>
		receipt(`${month}-${String(at + 1).padStart(2, "0")}`, {
			items: [item({ cents: 100 + at })],
		}),
	);

describe("a month of receipts", () => {
	it("is nothing without any", () => {
		expect(buildReceiptsList([], ASKED, TODAY)).toBeNull();
	});

	it("goes by weeks from Monday, cut at the edges of the month", () => {
		// 1 December 2026 is a Tuesday.
		const view = list([
			receipt("2026-11-30"),
			receipt("2026-12-01"),
			receipt("2026-12-06"),
			receipt("2026-12-07"),
			receipt("2026-12-28"),
		]);
		expect(slipsOf(view).map(({ title }) => title)).toEqual([
			"28–31 December",
			"7–13 December",
			"1–6 December",
		]);
		expect(view).toMatchObject({
			kind: "month",
			period: "2026-12",
			tally: { receipts: "4 receipts", total: "€4.00" },
			prevPeriod: "2026-11",
			nextPeriod: null,
		});
	});

	it("names a week of one day by that day", () => {
		// 1 November 2026 is a Sunday.
		const view = list([receipt("2026-11-01")]);
		expect(slipsOf(view)[0].title).toBe("1 November");
	});

	it("has the latest day first, and the latest saved first on one day", () => {
		const receipts = [
			receipt("2026-12-28"),
			receipt("2026-12-28"),
			receipt("2026-12-29"),
		];
		expect(idsOf(list(receipts))).toEqual(
			receipts.map(({ id }) => id).reverse(),
		);
		expect(list(receipts).first).toBe(receipts[2].id);
	});

	it("shows whole weeks, and the next one on asking", () => {
		const receipts = daily("2026-12", 31);
		const first = list(receipts);
		expect(slipsOf(first)).toHaveLength(2);
		expect(first).toMatchObject({
			tally: { receipts: "31 receipts" },
			next: { title: "14–20 December", receipts: "7 receipts" },
		});
		expect(slipsOf(list(receipts, { more: 1 }))).toHaveLength(3);
		expect(list(receipts, { more: 9 })).toMatchObject({ next: null });
	});

	it("always shows the receipt that is open", () => {
		const receipts = daily("2026-12", 31);
		expect(idsOf(list(receipts, { openId: receipts[0].id }))).toContain(
			receipts[0].id,
		);
	});

	it("opens on the open receipt's month, and else on the latest", () => {
		const receipts = [receipt("2026-09-05"), receipt("2026-12-05")];
		expect(list(receipts)).toMatchObject({ period: "2026-12" });
		expect(list(receipts, { openId: receipts[0].id })).toMatchObject({
			period: "2026-09",
		});
		expect(list(receipts, { period: "2026-10" })).toEqual({
			kind: "closed",
			first: null,
			period: "2026-10",
			nearest: "2026-09",
		});
		expect(list(receipts, { isDemo: true })).toMatchObject({
			period: "2026-09",
		});
	});

	it("draws each kind of thing once before any twice, the dearest first", () => {
		const view = list([
			receipt("2026-12-28", {
				items: [item({ cents: 100 }), item({ cents: 200 }), bread],
			}),
		]);
		const [trip] = slipsOf(view)[0].days[0].trips;
		expect(trip.itemCount).toBe(3);
		expect(trip.pictures).toHaveLength(3);
		expect(trip.pictures[0]).toBe(trip.pictures[2]);
		expect(trip.pictures[0]).not.toBe(trip.pictures[1]);
	});
});

describe("a year of receipts", () => {
	it("is a row a month, the latest first, as long as it was dear", () => {
		const view = list(
			[
				receipt("2026-11-02", { items: [item({ cents: 500 })] }),
				receipt("2026-12-02", { items: [item({ cents: 1000 })] }),
			],
			{ period: "2026" },
		);
		if (view.kind !== "year") throw new Error("Not a year");
		expect(
			view.rows.map(({ name, total, code }) => [name, total, code.length]),
		).toEqual([
			["December", "€10.00", 1],
			["November", "€5.00", 0.5],
		]);
	});
});

describe("a receipt saved twice", () => {
	const twice = () => [
		receipt("2026-12-28", { items: [item(), bread] }),
		receipt("2026-12-28", { items: [item(), bread] }),
	];

	it("is listed twice, marked once and counted once", () => {
		const receipts = twice();
		const view = list(receipts);
		expect(idsOf(view)).toHaveLength(2);
		expect(view).toMatchObject({
			tally: { receipts: "1 receipt", total: "€2.50" },
		});
		const [slip] = slipsOf(view);
		expect(slip.total).toBe("€2.50");
		expect(slip.days[0].trips.filter(({ isRepeat }) => isRepeat)).toHaveLength(
			1,
		);
	});

	it("is counted once by a search too", () => {
		expect(list(twice(), { search: searchFor("q=bread") })).toMatchObject({
			tally: { receipts: "1 receipt", total: "€1.50" },
		});
	});
});

describe("searching", () => {
	const receipts = [
		receipt("2026-07-05", { items: [item({ cents: 99 }), bread] }),
		receipt("2026-12-01", { items: [bread], store: "Larkmoor" }),
		receipt("2026-12-20", {
			items: [bread, item({ cents: 120 }), item({ cents: 80 })],
		}),
	];

	it("adds up the items found, by month, whatever the period", () => {
		const view = list(receipts, {
			search: searchFor("q=milk"),
			period: "2026-11",
		});
		expect(view).toMatchObject({
			kind: "search",
			first: receipts[2].id,
			tally: { receipts: "2 receipts", total: "€2.99" },
		});
		expect(slipsOf(view).map(({ title, total }) => [title, total])).toEqual([
			["December", "€2.00"],
			["July", "€0.99"],
		]);
		const [trip] = slipsOf(view)[0].days[0].trips;
		expect(trip.hits.map(({ price }) => price)).toEqual(["1.20", "0.80"]);
	});

	it("adds up whole receipts when a store was found", () => {
		const view = list(receipts, { search: searchFor("q=larkmoor") });
		expect(view.kind === "search" && view.tally.total).toBe("€1.50");
		expect(slipsOf(view)[0].days[0].trips[0].hits).toEqual([]);
		expect(idsOf(list(receipts, { store: "larkmoor" }))).toEqual([
			receipts[1].id,
		]);
	});

	it("says how many more it found than it shows", () => {
		const many = receipt("2026-12-20", {
			items: Array.from({ length: 7 }, () => item()),
		});
		const view = list([many], { search: searchFor("q=milk") });
		const [trip] = slipsOf(view)[0].days[0].trips;
		expect([trip.hits.length, trip.moreHits]).toEqual([5, 2]);
	});

	it("finds nothing without failing", () => {
		expect(list(receipts, { search: searchFor("q=zzz") })).toMatchObject({
			first: null,
			slips: [],
			next: null,
			tally: { receipts: "0 receipts" },
		});
	});

	it("points at the items it found", () => {
		const found = findReceipts(receipts, {
			search: searchFor("productType=pt-milk"),
			store: null,
		});
		expect(found.map(({ items }) => items)).toEqual([[0], [1, 2]]);
	});

	it("offers the stores and products found on most receipts", () => {
		const ideas = searchIdeas(receipts);
		expect(ideas.stores).toEqual([
			{ name: "Pennywren", count: 2 },
			{ name: "Larkmoor", count: 1 },
		]);
		expect(ideas.products.map(({ id, count }) => [id, count])).toEqual([
			["pt-bread", 3],
			["pt-milk", 2],
		]);
	});

	it("names what was picked instead of typed", () => {
		const label = (query: string, store: string | null = null) =>
			searchLabel(receipts, { search: searchFor(query), store });
		expect(label("", "LARKMOOR")).toBe("Larkmoor");
		expect(label("productType=pt-bread")).toBe("Bread");
		expect(label("productType=gone")).toBeNull();
		expect(label("q=milk")).toBeNull();
	});
});

describe("one receipt among the others", () => {
	const receipts = [
		receipt("2025-12-20"),
		receipt("2026-12-01", { items: [bread], store: "Larkmoor" }),
		receipt("2026-12-20", { items: [bread, item()] }),
		receipt("2026-12-24"),
	];
	const around = (id: string, query = "") =>
		receiptContext(receipts, id, { search: searchFor(query), store: null });

	it("knows the ones before and after it", () => {
		expect(around(receipts[2].id)).toMatchObject({
			month: "2026-12",
			older: { id: receipts[1].id, store: "Larkmoor", day: "1 Dec" },
			newer: { id: receipts[3].id, day: "24 Dec" },
			found: [],
		});
		expect(around(receipts[3].id)?.newer).toBeNull();
		expect(around("gone")).toBeNull();
	});

	it("leads from a copy to the receipt that is counted", () => {
		const copy = { ...receipts[2], id: "copy" };
		const all = [...receipts.slice(0, 3), copy, ...receipts.slice(3)];
		const copyOf = (id: string) =>
			receiptContext(all, id, { search: null, store: null })?.copyOf;
		expect(copyOf("copy")).toBe(receipts[2].id);
		expect(copyOf(receipts[2].id)).toBeNull();
	});

	it("goes from one found to the next in a search", () => {
		expect(around(receipts[2].id, "q=milk")).toMatchObject({
			older: { id: receipts[0].id, day: "20 Dec 2025" },
			found: [1],
		});
		// Not one of those found: the neighbours are everyone's.
		expect(around(receipts[1].id, "q=milk")).toMatchObject({
			older: { id: receipts[0].id },
			newer: { id: receipts[2].id },
		});
	});

	it("knows when else each item was bought, the latest first", () => {
		const [breads, milks] = around(receipts[2].id)?.times ?? [];
		expect(breads).toEqual({
			productTypeId: "pt-bread",
			count: 2,
			latest: [
				{ id: receipts[1].id, store: "Larkmoor", day: "1 Dec", price: "€1.50" },
			],
		});
		expect(milks.latest.map(({ id }) => id)).toEqual([
			receipts[3].id,
			receipts[0].id,
		]);
	});
});
