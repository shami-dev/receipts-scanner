import { describe, expect, it } from "vitest";
import type { PriceHistoryPurchase } from "~/lib/price-history";
import { buildStoreComparisons } from "~/lib/store-comparison";

const NOW = new Date("2026-12-28");

/** A 500 ml carton of egg whites for €3.15 at Mercadona, unless told otherwise. */
function purchase(
	overrides: Partial<PriceHistoryPurchase> & { on?: string } = {},
): PriceHistoryPurchase {
	const { on = "2026-12-12", ...rest } = overrides;
	const productName = rest.productName ?? "CLARA LIQUIDA 500ML";
	const storeName = rest.storeName ?? "MERCADONA";
	return {
		productId: productName,
		productName,
		productTypeName: "Egg whites",
		subcategoryId: "DAIRY:eggs",
		receiptId: `${storeName} ${on}`,
		storeName,
		storeAddress: null,
		transactionDate: new Date(on),
		unit: "pieces",
		quantity: 1,
		packSize: null,
		printedUnitPriceCents: null,
		grossPriceCents: 315,
		discountCents: 0,
		loyaltyDiscountCents: 0,
		...rest,
	};
}

/** The same thing at Celeiro: 320 ml for €2.37, so €7.41 per l against €6.30. */
const atCeleiro = (
	overrides: Partial<PriceHistoryPurchase> & { on?: string } = {},
) =>
	purchase({
		storeName: "CELEIRO",
		productName: "CLARA OVO LIQ. 320ML",
		grossPriceCents: 237,
		on: "2026-12-03",
		...overrides,
	});

const weighed = (
	storeName: string,
	quantity: number,
	centsPerKg: number,
	overrides: Partial<PriceHistoryPurchase> & { on?: string } = {},
) =>
	purchase({
		storeName,
		productName: "PEPINO",
		productTypeName: "Cucumber",
		subcategoryId: "PRODUCE:fresh-vegetables",
		unit: "kg",
		quantity,
		printedUnitPriceCents: centsPerKg,
		grossPriceCents: Math.round(quantity * centsPerKg),
		...overrides,
	});

const build = (...purchases: PriceHistoryPurchase[]) =>
	buildStoreComparisons(purchases, NOW);

/** The only comparison there is. */
function only(...purchases: PriceHistoryPurchase[]) {
	const { comparisons } = build(...purchases);
	expect(comparisons).toHaveLength(1);
	return comparisons[0];
}

const nothing = { comparisons: [], missingSizes: [], missingSizesText: null };

describe("buildStoreComparisons", () => {
	it("compares two stores' different sizes per litre, from one purchase in each", () => {
		expect(only(purchase(), atCeleiro())).toMatchObject({
			title: "Egg whites",
			headline: "Cheapest at MERCADONA",
			lead: "15% less than CELEIRO",
			notes: [],
			priceText: "€6.30",
			unitLabel: "per l",
			leftOut: [],
			stores: [
				{
					storeName: "MERCADONA",
					printedName: "CLARA LIQUIDA 500ML",
					sizeText: "500 ml",
					paidText: "€3.15",
					cardPaidText: null,
					dateText: "12 Dec 2026",
					priceText: "€6.30",
					offer: false,
					leads: true,
				},
				{ storeName: "CELEIRO", priceText: "€7.41", leads: false },
			],
		});
	});

	it("leaves out a product type bought in one store only", () => {
		expect(build(purchase(), purchase({ on: "2026-11-02" }))).toEqual(nothing);
	});

	it("counts the branches of one chain as one store", () => {
		expect(
			build(
				purchase({ storeName: "LIDL" }),
				purchase({ storeName: "Lidl & Cia Benfica" }),
			),
		).toEqual(nothing);
	});

	it("counts two spellings of a store outside the chain list as one", () => {
		expect(
			build(
				purchase({ storeName: "MERCEARIA ROSA" }),
				purchase({ storeName: "Mercearia Rosa" }),
			),
		).toEqual(nothing);
	});

	it("doesn't compare different product types, nor one name in two subcategories", () => {
		expect(build(purchase(), atCeleiro({ productTypeName: "Eggs" }))).toEqual(
			nothing,
		);
		expect(
			build(purchase(), atCeleiro({ subcategoryId: "FROZEN:frozen-meals" })),
		).toEqual(nothing);
	});

	it("leaves out what isn't food", () => {
		const bag = { subcategoryId: "OTHER:not-food", productName: "SACOS 30L" };
		expect(build(purchase(bag), atCeleiro(bag))).toEqual(nothing);
	});

	it("goes by a store's latest regular price, not its cheapest or its average", () => {
		const { stores } = only(
			purchase({ grossPriceCents: 250, on: "2026-10-01" }),
			purchase({ grossPriceCents: 330, on: "2026-12-20" }),
			purchase({ grossPriceCents: 300, on: "2026-11-01" }),
			atCeleiro(),
		);
		expect(stores[0]).toMatchObject({
			priceText: "€6.60",
			dateText: "20 Dec 2026",
		});
	});

	it("takes the lower of two regular prices from one day", () => {
		const { stores } = only(
			purchase({ productName: "CLARA BIO 500ML", grossPriceCents: 450 }),
			purchase(),
			atCeleiro(),
		);
		expect(stores[0].priceText).toBe("€6.30");
	});

	it("uses an earlier purchase when the latest gives no size", () => {
		const { stores } = only(
			purchase({ on: "2026-11-01" }),
			purchase({ productName: "CLARA LIQUIDA", on: "2026-12-20" }),
			atCeleiro(),
		);
		expect(stores[0].dateText).toBe("1 Nov 2026");
	});

	it("divides by every pack bought, and says how many there were", () => {
		const { stores } = only(
			purchase({ quantity: 2, grossPriceCents: 630 }),
			atCeleiro(),
		);
		expect(stores[0]).toMatchObject({
			sizeText: "2 × 500 ml",
			paidText: "€6.30",
			priceText: "€6.30",
		});
	});

	it("uses a size someone typed, and none where they cleared it", () => {
		const typed = purchase({ productName: "CLARA", packSize: "500 ml" });
		expect(only(typed, atCeleiro()).priceText).toBe("€6.30");
		expect(
			build(purchase({ packSize: "" }), atCeleiro()).comparisons,
		).toHaveLength(0);
	});

	it("compares eggs per egg", () => {
		const eggs = { productTypeName: "Eggs" };
		expect(
			only(
				purchase({
					...eggs,
					productName: "12 OVOS CLASSE L",
					grossPriceCents: 320,
				}),
				atCeleiro({
					...eggs,
					productName: "OVOS M SOLO 6 UN",
					grossPriceCents: 179,
				}),
			),
		).toMatchObject({
			lead: "11% less than CELEIRO",
			priceText: "€0.27",
			unitLabel: "per piece",
		});
	});

	it("quotes cheap pieces per 100, so rounding doesn't decide the winner", () => {
		const tea = { productTypeName: "Tea bags" };
		expect(
			only(
				purchase({ ...tea, productName: "CHA 100 UN", grossPriceCents: 149 }),
				atCeleiro({ ...tea, productName: "CHA 40 UN", grossPriceCents: 55 }),
			),
		).toMatchObject({
			headline: "Cheapest at CELEIRO",
			lead: "8% less than MERCADONA",
			priceText: "€1.38",
			unitLabel: "per 100 pieces",
			stores: [{ priceText: "€1.38" }, { priceText: "€1.49" }],
		});
	});

	it("says the same whatever order the purchases arrive in", () => {
		const purchases = [
			purchase({ productName: "CLARA BIO 500ML" }),
			purchase({ discountCents: 60, loyaltyDiscountCents: 60 }),
			purchase({ quantity: 2, grossPriceCents: 630 }),
			atCeleiro({ storeName: "MERCEARIA JOSÉ" }),
			atCeleiro({ storeName: "MERCEARIA JOSE", receiptId: "another" }),
			atCeleiro({ storeName: "ALDI", productName: "CLARA" }),
			purchase({ storeName: "ALDI", productName: "CLARA 1KG" }),
			purchase({ productName: "KEFIR", productTypeName: "Kefir" }),
			atCeleiro({ productName: "KEFIR", productTypeName: "Kefir" }),
			purchase({
				productName: "KEFIR",
				productTypeName: "Kefir",
				receiptId: "same day",
			}),
		];
		const expected = build(...purchases);
		for (let i = 0; i < purchases.length; i++) {
			purchases.push(...purchases.splice(0, 1));
			expect(build(...purchases)).toEqual(expected);
			expect(build(...[...purchases].reverse())).toEqual(expected);
		}
	});

	describe("weighed food", () => {
		it("uses the printed price per kg over one divided out of a rounded total", () => {
			expect(
				only(weighed("LIDL", 0.514, 299), weighed("MERCADONA", 0.332, 299)),
			).toMatchObject({
				headline: "Same price at LIDL and MERCADONA",
				lead: null,
				priceText: "€2.99",
				stores: [{ sizeText: "0.514 kg" }, { sizeText: "0.332 kg" }],
			});
		});

		it("compares it with a pack whose size is known", () => {
			expect(
				only(
					weighed("LIDL", 0.41, 159),
					purchase({
						productName: "PEPINO 500G",
						productTypeName: "Cucumber",
						subcategoryId: "PRODUCE:fresh-vegetables",
						grossPriceCents: 90,
					}),
				),
			).toMatchObject({ headline: "Cheapest at LIDL", unitLabel: "per kg" });
		});

		it("skips exactly 1 kg while the form could still invent it", () => {
			const lidl = weighed("LIDL", 0.41, 159);
			expect(build(lidl, weighed("MERCADONA", 1, 60))).toEqual(nothing);
			expect(
				only(lidl, weighed("MERCADONA", 1, 180, { on: "2026-12-26" })).stores,
			).toHaveLength(2);
			const litre = {
				unit: "l",
				productName: "LEITE",
				packSize: null,
			} as const;
			expect(build(purchase(litre), atCeleiro())).toEqual(nothing);
		});
	});

	describe("offers", () => {
		const offer = { discountCents: 100 };

		it("quotes the regular price over a later, lower offer", () => {
			const { headline, stores } = only(
				atCeleiro({ grossPriceCents: 300 }),
				atCeleiro({ grossPriceCents: 200, ...offer, on: "2026-12-20" }),
				purchase(),
			);
			expect(headline).toBe("Cheapest at MERCADONA");
			expect(stores[1]).toMatchObject({ offer: false, priceText: "€9.38" });
		});

		it("never calls a store the cheapest on an offer price", () => {
			expect(only(purchase(), atCeleiro(offer))).toMatchObject({
				headline: "Regular price at MERCADONA",
				lead: null,
				notes: ["Only an offer price at CELEIRO so far"],
				priceText: "€6.30",
				stores: [
					{ storeName: "MERCADONA", offer: false },
					{
						storeName: "CELEIRO",
						offer: true,
						leads: false,
						paidText: "€1.37",
						priceText: "€4.28",
					},
				],
			});
		});

		it("still compares the regular prices when a third store has only an offer", () => {
			const { headline, stores } = only(
				purchase(),
				atCeleiro(),
				purchase({ storeName: "LIDL", ...offer }),
			);
			expect(headline).toBe("Cheapest at MERCADONA");
			expect(stores.map((s) => s.storeName)).toEqual([
				"MERCADONA",
				"CELEIRO",
				"LIDL",
			]);
		});

		it("says so when there are only offers", () => {
			const { headline, lead, stores } = only(
				purchase(offer),
				atCeleiro(offer),
			);
			expect(headline).toBe("Only offer prices so far");
			expect(lead).toBeNull();
			expect(stores.some((s) => s.leads)).toBe(false);
		});
	});

	describe("loyalty cards", () => {
		const card = (cents: number) => ({
			discountCents: cents,
			loyaltyDiscountCents: cents,
		});

		it("leaves the discount out of the comparison, and shows what was paid with it", () => {
			const { headline, notes, stores } = only(
				purchase(card(15)),
				atCeleiro(card(20)),
			);
			expect(headline).toBe("Cheapest at MERCADONA");
			expect(notes).toEqual([]);
			expect(stores[1]).toMatchObject({
				priceText: "€7.41",
				paidText: "€2.37",
				cardPaidText: "€2.17",
				offer: false,
			});
		});

		it("notes the store the card makes the cheapest", () => {
			expect(only(purchase(), atCeleiro(card(60))).notes).toEqual([
				"With your card: CELEIRO, €5.53",
			]);
		});

		it("notes the card that settles a tie, not one that only makes it", () => {
			const tied = { productName: "CLARA 500ML", grossPriceCents: 315 };
			expect(
				only(purchase(), atCeleiro({ ...tied, ...card(15) })).notes,
			).toEqual(["With your card: CELEIRO, €6.00"]);
			expect(
				only(
					purchase(),
					atCeleiro({ ...tied, grossPriceCents: 330, ...card(15) }),
				).notes,
			).toEqual([]);
		});
	});

	describe("measures", () => {
		const pickles = {
			productTypeName: "Pickled cucumbers",
			subcategoryId: "PANTRY:cans-jars",
		};

		it("never sets a price per kg against one per litre or per piece", () => {
			expect(
				build(purchase(), atCeleiro({ productName: "CLARA 320G" })),
			).toEqual(nothing);
		});

		it("never sets a drained weight against a gross one", () => {
			const drained = purchase({ ...pickles, productName: "PEPINOS 670/370G" });
			const gross = atCeleiro({ ...pickles, productName: "PEPINOS 370G" });
			expect(build(drained, gross)).toEqual(nothing);
			expect(
				only(drained, atCeleiro({ ...pickles, productName: "PEPINO 720/360G" }))
					.unitLabel,
			).toBe("per kg drained");
		});

		it("compares the measure most stores share, and says where another is used", () => {
			expect(
				only(
					purchase(),
					atCeleiro(),
					purchase({ storeName: "ALDI", productName: "CLARA 500G" }),
				),
			).toMatchObject({
				unitLabel: "per l",
				stores: [{ storeName: "MERCADONA" }, { storeName: "CELEIRO" }],
				leftOut: ["Also bought at ALDI, where the price is per kg."],
			});
		});
	});

	describe("missing sizes", () => {
		const unsized = { productName: "KEFIR NATURAL", productTypeName: "Kefir" };

		it("never takes a pack with no size for one piece", () => {
			expect(
				build(
					purchase({ ...unsized, on: "2026-12-01" }),
					atCeleiro({ ...unsized, on: "2026-12-09" }),
				),
			).toEqual({
				comparisons: [],
				missingSizes: [
					{
						key: "DAIRY:eggs:Kefir",
						title: "Kefir",
						note: "No size at CELEIRO or MERCADONA",
						receiptId: "CELEIRO 2026-12-09",
					},
				],
				missingSizesText:
					"1 product can't be compared because a size is missing",
			});
		});

		it("names only the store whose size is missing", () => {
			const { missingSizes } = build(
				purchase(),
				atCeleiro({ productName: "CLARA OVO" }),
			);
			expect(missingSizes).toMatchObject([
				{ note: "No size at CELEIRO", receiptId: "CELEIRO 2026-12-03" },
			]);
		});

		it("mentions a third store with no size inside the comparison", () => {
			const pingoDoce = { storeName: "PINGO DOCE", productName: "CLARA OVO" };
			const { leftOut } = only(purchase(), atCeleiro(), purchase(pingoDoce));
			expect(leftOut).toEqual([
				"Also bought at PINGO DOCE, but that receipt gives no size.",
			]);
			expect(
				only(
					purchase(),
					atCeleiro(),
					purchase(pingoDoce),
					purchase({ ...pingoDoce, on: "2026-11-05" }),
				).leftOut,
			).toEqual([
				"Also bought at PINGO DOCE, but those receipts give no size.",
			]);
		});

		it("doesn't ask for a size that is already there", () => {
			// Six of a six-pack may be six bottles or six packs.
			const water = { productName: "AGUA 6X1.5L", quantity: 6 };
			expect(build(purchase(water), atCeleiro())).toEqual(nothing);
			expect(
				only(purchase(), atCeleiro(), purchase({ ...water, storeName: "ALDI" }))
					.leftOut,
			).toEqual([
				"Also bought at ALDI, but that receipt doesn't say whether it was packs or single items.",
			]);
		});

		it('counts them as "more" beside products that do compare', () => {
			expect(
				build(
					purchase(),
					atCeleiro(),
					purchase(unsized),
					atCeleiro(unsized),
					purchase({ ...unsized, productTypeName: "Skyr" }),
					atCeleiro({ ...unsized, productTypeName: "Skyr" }),
				).missingSizesText,
			).toBe("2 more products can't be compared because a size is missing");
		});
	});

	describe("the headline", () => {
		it("names an equal price", () => {
			const same = { productName: "CLARA 500ML", grossPriceCents: 315 };
			expect(
				only(purchase(), atCeleiro(same), purchase({ storeName: "ALDI" })),
			).toMatchObject({
				headline: "Same price at ALDI, CELEIRO and MERCADONA",
				lead: null,
			});
		});

		it("names both of two cheapest stores against the next", () => {
			expect(
				only(purchase(), purchase({ storeName: "ALDI" }), atCeleiro()),
			).toMatchObject({
				headline: "Cheapest at ALDI and MERCADONA",
				lead: "15% less than CELEIRO",
			});
		});

		it("never rounds a real difference down to none", () => {
			expect(
				only(purchase(), purchase({ storeName: "ALDI", grossPriceCents: 316 }))
					.lead,
			).toBe("<1% less than ALDI");
		});

		it("says when a price it rests on is old", () => {
			expect(only(purchase({ on: "2026-03-14" }), atCeleiro()).notes).toEqual([
				"MERCADONA price from March",
			]);
			expect(
				only(
					purchase({ on: "2026-03-14" }),
					atCeleiro({ on: "2025-11-02", grossPriceCents: 237 }),
				).notes,
			).toEqual(["Prices from November 2025 and March"]);
			expect(only(purchase({ on: "2026-09-28" }), atCeleiro()).notes).toEqual(
				[],
			);
			// The month three back has no 31st.
			const { comparisons } = buildStoreComparisons(
				[purchase({ on: "2027-03-01" }), atCeleiro({ on: "2027-05-30" })],
				new Date("2027-05-31"),
			);
			expect(comparisons[0].notes).toEqual([]);
		});
	});

	describe("order", () => {
		const type = (
			name: string,
			cents: number,
			overrides: Partial<PriceHistoryPurchase> = {},
		) => [
			purchase({ productTypeName: name, grossPriceCents: cents }),
			purchase({
				productTypeName: name,
				grossPriceCents: cents + 50,
				storeName: "LIDL",
				...overrides,
			}),
		];

		it("puts the most spent first, and ones with nothing to act on last", () => {
			const { comparisons } = build(
				...type("Little", 100),
				...type("Same price", 9000, { grossPriceCents: 9000 }),
				...type("Offer only", 8000, { discountCents: 500 }),
				...type("Lots", 900),
			);
			expect(comparisons.map((c) => c.title)).toEqual([
				"Lots",
				"Little",
				"Same price",
				"Offer only",
			]);
		});
	});

	it("ignores an item that cost nothing", () => {
		expect(build(purchase(), atCeleiro({ grossPriceCents: 0 }))).toEqual(
			nothing,
		);
	});
});
