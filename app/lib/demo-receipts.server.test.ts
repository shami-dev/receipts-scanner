import { describe, expect, it } from "vitest";
import {
	demoPictureAt,
	demoPicturePath,
	demoPictureUrl,
} from "~/lib/demo-picture.server";
import {
	demoAnchor,
	type PrintedReceipt,
	printedSample,
	SAMPLE_RECEIPTS,
	SAMPLE_REVIEWS,
	savedSamples,
	scannedSamples,
} from "~/lib/demo-receipts.server";
import { dayOf } from "~/lib/insights/period";
import { readItem, readShelfPrice } from "~/lib/insights/read-item";
import { answerFor } from "~/lib/prices/answer";
import { compareStores, findChanges, isClear } from "~/lib/prices/compare";
import { finderFor } from "~/lib/prices/find";
import { buildPriceBook } from "~/lib/prices/price-book.server";
import { listedProductNamed } from "~/lib/product-list";
import { createReceiptDraft } from "~/lib/receipt-draft";
import {
	canonicalizeSubcategory,
	isNotFood,
	subcategoryIdFor,
} from "~/lib/receipt-taxonomy";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	seedWithDateSwap,
} from "~/lib/review-date-plausibility";
import { reconcileDraft } from "~/lib/review-reconciliation";
import { isUnanswered, pickOf } from "~/lib/scan-pick";
import { chainOf, isKnownChain } from "~/lib/store-chain";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every Monday from the end of 2026 to the start of 2034. */
const ANCHORS = Array.from(
	{ length: 370 },
	(_, week) => new Date(Date.UTC(2026, 11, 21) + week * 7 * DAY_MS),
);

function review(id: string, anchor: Date) {
	const scanned = scannedSamples(anchor).find((sample) => sample.id === id);
	const printed = printedSample(id, anchor);
	if (!scanned || !printed) throw new Error(`No review ${id}`);
	return { ...scanned, printed };
}

describe("the sample receipts", () => {
	const samples = savedSamples(ANCHORS[0]);
	const everything = [
		...samples,
		...SAMPLE_REVIEWS.map(({ id }) => review(id, ANCHORS[0]).printed),
	];

	it("cover fourteen months at four usual stores and two rare ones", () => {
		expect(samples.length).toBeGreaterThanOrEqual(45);
		expect(new Set(samples.map(({ store }) => store.name)).size).toBe(6);
		const days = SAMPLE_RECEIPTS.map(({ daysAgo }) => daysAgo);
		expect(days).toEqual([...days].sort((a, b) => b - a));
		expect(days[0]).toBe(440);
	});

	it("have ids of their own", () => {
		const ids = everything.map(({ id }) => id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("never use a real chain's name", () => {
		for (const { store } of everything) {
			expect(chainOf(store.name, store.address)).toBe(store.name);
			expect(isKnownChain(store.name)).toBe(false);
		}
	});

	it("are whole cents that add up, in the app's own categories", () => {
		for (const { items, totalPaidCents } of everything) {
			expect(items.reduce((sum, i) => sum + i.totalPriceCents, 0)).toBe(
				totalPaidCents,
			);
			for (const item of items) {
				for (const cents of [
					item.unitPriceCents,
					item.grossPriceCents,
					item.discountCents,
					item.totalPriceCents,
				]) {
					expect(Number.isInteger(cents)).toBe(true);
				}
				expect(item.totalPriceCents).toBeGreaterThan(0);
				expect(item.grossPriceCents - item.discountCents).toBe(
					item.totalPriceCents,
				);
				expect(canonicalizeSubcategory(item.category, item.subcategory)).toBe(
					item.subcategory,
				);
				expect(item.pantryRelevant).toBe(!isNotFood(item));
			}
		}
	});

	it("give Prices something in every part, whichever week it is", () => {
		for (const anchor of ANCHORS.slice(0, 60)) {
			const book = buildPriceBook(
				savedSamples(anchor).map(asListed),
				dayOf(anchor),
			);
			const comparisons = compareStores(book);
			expect(comparisons.filter(isClear).length).toBeGreaterThan(5);
			expect(comparisons.every(isClear)).toBe(false);
			const changes = findChanges(book).map(({ by }) => by);
			expect(changes.some((by) => by > 0)).toBe(true);
			expect(changes.some((by) => by < 0)).toBe(true);

			const { find, ideas } = finderFor(book);
			expect(ideas.title).toBe("From stores you rarely visit");
			const [milk] = find("coconut milk").hits;
			expect(answerFor(book, milk.thing)).toMatchObject({
				isClear: true,
				packs: [{ size: 250 }, { size: 400 }, { size: 1000 }],
			});
			const [whites] = find("egg whites").hits;
			expect(answerFor(book, whites.thing).packs).toHaveLength(2);
		}
	});
});

/** A sample as the pages read it once it is saved. */
function asListed({ id, store, date, items, totalPaidCents }: PrintedReceipt) {
	return {
		id,
		day: dayOf(date),
		at: date.getTime(),
		store: store.name,
		storeName: store.name,
		storeAddress: store.address,
		currency: "EUR",
		paidCents: totalPaidCents,
		depositCents: 0,
		items: items.map((item) => {
			const line = {
				...item,
				productName: item.productType,
				subcategoryId: subcategoryIdFor(item.category, item.subcategory),
				isFood: !isNotFood(item),
				quantity: item.quantity ?? 1,
				quantityPrinted: item.quantity,
				packSize: null,
				unitPriceCents: item.unitPriceCents ?? item.totalPriceCents,
			};
			return {
				...readItem(line),
				productTypeId: listedProductNamed(item.productType)?.id ?? "",
				price: readShelfPrice(line),
			};
		}),
	};
}

describe("the anchor day", () => {
	it("is the latest Monday, all week", () => {
		for (let day = 0; day < 7; day++) {
			const now = new Date(Date.UTC(2026, 11, 21 + day, 23, 59));
			expect(demoAnchor(now)).toEqual(ANCHORS[0]);
		}
		expect(demoAnchor(new Date("2026-12-20T23:59:59Z"))).not.toEqual(
			ANCHORS[0],
		);
	});

	it("comes after every date, so none is ever in the future", () => {
		for (const anchor of ANCHORS) {
			for (const { date } of savedSamples(anchor)) {
				expect(date < anchor).toBe(true);
			}
			for (const { id, scannedAt } of scannedSamples(anchor)) {
				expect(scannedAt < anchor).toBe(true);
				expect(review(id, anchor).printed.date < scannedAt).toBe(true);
			}
		}
	});
});

describe("the receipts waiting in To review", () => {
	it("has one that has nothing wrong", () => {
		for (const anchor of ANCHORS) {
			const { extracted, printed } = review("demo-review-1", anchor);
			expect(
				extracted.receipt.items.map(({ scanPick, ...item }) => item),
			).toEqual(printed.items);
			expect(extracted.receipt.reconciliation?.ok).toBe(true);
			expect(reconcileDraft(createReceiptDraft(extracted)).matches).toBe(true);
			for (const days of [0, 7]) {
				expect(
					checkTransactionDatePlausibility(
						extracted.receipt.transactionDate,
						new Date(anchor.getTime() + days * DAY_MS),
					),
				).toEqual({ plausible: true, suggestion: null });
			}
		}
	});

	it("has picks a real scan would be just as sure of", () => {
		for (const { extracted } of scannedSamples(ANCHORS[0])) {
			for (const { rawName, productType, scanPick } of extracted.receipt
				.items) {
				const product = listedProductNamed(productType);
				if (!product) throw new Error(`${productType} isn't on the list.`);
				expect(scanPick, rawName).toEqual(pickOf(rawName, product));
			}
		}
	});

	it("asks about two products on the long one, with the right one to pick", () => {
		const { extracted, printed } = review("demo-review-4", ANCHORS[0]);
		const { items } = extracted.receipt;
		const unsure = items.flatMap(({ scanPick }, line) =>
			isUnanswered(scanPick) ? [line] : [],
		);
		expect(unsure).toHaveLength(2);
		for (const line of unsure) {
			const right = listedProductNamed(printed.items[line].productType);
			expect(items[line].productType).not.toBe(right?.name);
			expect(items[line].scanPick?.choices).toContain(right?.id);
		}
	});

	it("has one whose items don't add up to its total", () => {
		const { extracted, printed } = review("demo-review-2", ANCHORS[0]);
		// What the list's badge reads, and what the review page works out live.
		expect(extracted.receipt.reconciliation?.failures).toHaveLength(1);
		expect(reconcileDraft(createReceiptDraft(extracted))).toMatchObject({
			matches: false,
			gapCents: 500,
		});
		expect(extracted.receipt.totalPaidCents).toBe(printed.totalPaidCents);
	});

	it("has one whose date is caught, whatever week it is", () => {
		for (const anchor of ANCHORS) {
			const { extracted, printed } = review("demo-review-3", anchor);
			const printedDate = printed.date.toISOString().slice(0, 19);
			const read = extracted.receipt.transactionDate;
			expect(read).not.toBe(printedDate);
			expect(checkTransactionYear(read, anchor).inRange).toBe(
				read.slice(0, 4) <= String(anchor.getUTCFullYear()),
			);
			for (const days of [0, 3, 7]) {
				const now = new Date(anchor.getTime() + days * DAY_MS);
				expect(checkTransactionDatePlausibility(read, now).plausible).toBe(
					false,
				);
				// If review offers another date, it's the one on the picture.
				const { swap } = seedWithDateSwap(extracted, now);
				expect(swap?.suggested ?? printedDate).toBe(printedDate);
			}
		}
	});

	it("offers the printed date for as long as a year can pass for a day", () => {
		for (const anchor of ANCHORS.filter((a) => a.getUTCFullYear() < 2029)) {
			const { extracted } = review("demo-review-3", anchor);
			expect(seedWithDateSwap(extracted, anchor).swap).not.toBeNull();
		}
	});
});

describe("the pictures", () => {
	const anchor = ANCHORS[0];
	const now = new Date(anchor.getTime() + 2 * DAY_MS);

	function picture(path: string | null) {
		const [, day, id] = path?.match(/demo-receipt\/(.+)\/(.+)$/) ?? [];
		return demoPictureAt(day, id, now);
	}

	it("print the date and total the saved receipt has", () => {
		for (const { id, date, totalPaidCents, store } of savedSamples(anchor)) {
			const svg = picture(demoPictureUrl({ id, transactionDate: date }));
			const [y, m, d] = date.toISOString().slice(0, 10).split("-");
			expect(svg).toContain(`>${d}/${m}/${y}<`);
			expect(svg).toContain(`>${(totalPaidCents / 100).toFixed(2)}<`);
			expect(svg).toContain(`>${store.name}<`);
		}
	});

	it("show the correct value where the scan misread it", () => {
		const price = picture(demoPicturePath("demo-review-2", anchor));
		expect(price).toContain(">6.99 A<");
		expect(price).not.toContain("1.99");

		const { extracted, printed } = review("demo-review-3", anchor);
		const date = picture(demoPicturePath("demo-review-3", anchor));
		const [y, m, d] = printed.date.toISOString().slice(0, 10).split("-");
		expect(date).toContain(`>${d}/${m}/${y}<`);
		expect(date).not.toContain(extracted.receipt.transactionDate.slice(0, 4));
	});

	it("exist only for the samples, on days the demo has been dated from", () => {
		expect(demoPictureAt("2026-12-21", "demo-01", now)).not.toBeNull();
		expect(
			demoPictureUrl({ id: crypto.randomUUID(), transactionDate: now }),
		).toBeNull();
		for (const [day, id] of [
			["2026-12-21", "someone-elses-receipt"],
			["2026-12-22", "demo-01"], // a Tuesday
			["2026-12-28", "demo-01"], // next week
			["2026-02-30", "demo-01"],
			["2026-13-01", "demo-01"],
			["<script>", "demo-01"],
		]) {
			expect(demoPictureAt(day, id, now)).toBeNull();
		}
	});
});
