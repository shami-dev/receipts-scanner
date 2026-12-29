import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	amountBought,
	asPacksSold,
	isPackSizeReadable,
	linePackSize,
	packSizeInput,
	pricePerMeasureText,
	storedPackSize,
} from "~/lib/pack-size";
import { readPackSize, readTypedPackSize } from "~/lib/product-name";
import {
	addItem,
	commitItemPackSize,
	createReceiptDraft,
	draftMatchesExtraction,
	updateItemField,
	updateItemPackSizeInput,
} from "~/lib/receipt-draft";
import { validateDraft } from "~/lib/receipt-draft-validation";

function item(
	rawName: string,
	totalPriceCents = 100,
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem {
	return {
		rawName,
		category: "DAIRY",
		subcategory: "Cheese",
		productType: "",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: null,
		grossPriceCents: totalPriceCents,
		discountCents: 0,
		totalPriceCents,
		taxClass: "A",
		taxRatePercent: 6,
		pantryRelevant: true,
		...overrides,
	};
}

const extractionOf = (...items: ExtractedReceiptItem[]) => ({
	store: { name: "MERCADO", address: null },
	receipt: {
		transactionDate: "2026-12-20T12:00:00.000Z",
		totalPaidCents: 100,
		currency: "EUR",
		items,
	},
});

describe("the size of a line", () => {
	it.each([
		["CLARA LÍQUIDA 300 ML", 240, "300 ml", "€8.00 per l"],
		["CENOURA EMB. 500 G", 110, "500 g", "€2.20 per kg"],
		["12 OVOS CLASSE L", 300, "12 pieces", "€0.25 per piece"],
		["QUEIJO COTTAGE", 150, "", undefined],
		["REQUEIJÃO ESPINAFRES", 210, "", undefined],
		["FIGO EMBALADO", 230, "", undefined],
		["PEPINO", 60, "", undefined],
	])("reads %s", (rawName, cents, size, perMeasure) => {
		const line = item(rawName, cents);
		expect(packSizeInput(line)).toBe(size);
		expect(pricePerMeasureText(line, "EUR")).toBe(perMeasure);
		// Nobody typed it, so there is nothing to store.
		expect(storedPackSize(line)).toBeNull();
	});

	it("spreads the total over every pack bought", () => {
		const two = item("CLARA LÍQUIDA 300 ML", 480, { quantity: 2 });
		expect(linePackSize(two)?.label).toBe("300 ml");
		expect(pricePerMeasureText(two, "EUR")).toBe("€8.00 per l");
	});

	it("prices a multipack over all it holds, unless its bottles may be counted", () => {
		const pack = item("CERVEJA 6X33CL", 396);
		expect(packSizeInput(pack)).toBe("6 × 33 cl");
		expect(pricePerMeasureText(pack, "EUR")).toBe("€2.00 per l");
		expect(
			pricePerMeasureText({ ...pack, quantity: 6 }, "EUR"),
		).toBeUndefined();
	});

	it("prices drained food by its drained weight", () => {
		const jar = item("PEPINOS, 670/370G", 148);
		expect(packSizeInput(jar)).toBe("370 g of 670 g");
		expect(pricePerMeasureText(jar, "EUR")).toBe("€4.00 per kg drained");
	});

	it.each([
		["sold by weight", { unit: "kg" as const }],
		["sold by volume", { unit: "l" as const }],
		["not food", { category: "OTHER" as const, subcategory: "Not Food" }],
	])("is none for a line %s", (_, overrides) => {
		const line = item("SACOS 30L", 200, { ...overrides, packSize: "2 kg" });
		expect(linePackSize(line)).toBeNull();
		expect(storedPackSize(line)).toBeNull();
	});

	it("gives no price per kg for a free line, or one with no quantity", () => {
		expect(pricePerMeasureText(item("ARROZ 1KG", 0), "EUR")).toBeUndefined();
		expect(
			pricePerMeasureText(item("ARROZ 1KG", 100, { quantity: 0 }), "EUR"),
		).toBeUndefined();
	});
});

describe("a count of pieces", () => {
	const countIn = (name: string) => {
		const size = readPackSize(name);
		return size?.per === "piece" ? size.count : null;
	};

	it.each([
		["12 OVOS CLASSE L", 12],
		["1 12 OVOS CLASSE L", 12],
		["2 6 OVOS M", 6],
		["1 OVOS CLASSE L 12", 12],
		["OVOS CLASSE M 12", 12],
		["OVOS BIO M/L 6", 6],
		["OVOS 12L", 12],
		["OVOS SOLO X10", 10],
		// "CL" is the egg's class here, not centilitres.
		["OVOS 6 CL M", 6],
		["OVOS SOLO 12 CL.L", 12],
		["OVOS 10 CL A", 10],
		["1 OVOS 6 CL M", 6],
		["OVOS CLASSE M 12UN", 12],
		["PÃO DE LEITE 10 UN", 10],
		["IOGURTE NATURAL 4UNID", 4],
		["CAFÉ CÁPSULAS 10PCS", 10],
		["CERVEJA PACK 6", 6],
	])("is read from %s", (name, count) => {
		expect(countIn(name)).toBe(count);
	});

	it.each([
		// One number that may be how many boxes were bought.
		"2 OVOS CLASSE L",
		"1 OVOS CLASSE L",
		// Two that could each be the count.
		"6 12 OVOS CLASSE L",
		"OVOS 6 12",
		"OVOS 12 53/63G",
		// Not the eggs' own number.
		"MASSA C/OVO N 12",
		"OVOS CLASSE A3",
		"OVOS 12% DESC",
		"OVO KINDER SURPRESA 20",
		"OVOS CHOCOLATE 20",
		// A count beside something else, or one that may be kinds.
		"PACK 4+1",
		"IOGURTE 4 UN 125G",
		"PACK 3 QUEIJOS",
		"FARINHA TIPO 65 UN",
		"MAÇÃ CAL. 70 UN",
		"PEPINO 1 UN",
		"DETERGENTE X4",
		"7 CEREAIS",
	])("is not guessed from %s", (name) => {
		expect(countIn(name)).toBeNull();
	});

	it("never reads a volume from an egg's class", () => {
		expect(readPackSize("OVOS 7 CL M")).toBeNull();
	});

	it("leaves liquid eggs their volume", () => {
		expect(readPackSize("OVOS LIQUIDOS 1L")?.label).toBe("1 l");
	});

	it("can be typed, and is stored as text like any size", () => {
		const eggs = item("OVOS CLASSE L", 150, { packSize: "6 un" });
		expect(storedPackSize(eggs)).toBe("6 pieces");
		expect(pricePerMeasureText(eggs, "EUR")).toBe("€0.25 per piece");
	});

	it("gives no price per egg where the receipt may count the eggs", () => {
		const twelve = item("12 OVOS CLASSE L", 300, { quantity: 12 });
		expect(pricePerMeasureText(twelve, "EUR")).toBeUndefined();
	});
});

describe("amountBought", () => {
	// Used to come back as 0 pieces, shown as "€∞ per piece".
	it("is unknown when the quantity rounds it to nothing", () => {
		const line = item("OVOS 4 UN", 100, { quantity: 0.001 });
		expect(amountBought(line)).toBeNull();
		expect(pricePerMeasureText(line, "EUR")).toBeUndefined();
	});

	const amount = (
		rawName: string,
		overrides: Partial<ExtractedReceiptItem> = {},
	) => {
		const bought = amountBought(item(rawName, 100, overrides));
		return bought && `${bought.totalInBaseUnit} ${bought.per}`;
	};

	it("is the quantity times the size, however the size is known", () => {
		expect(amount("CLARA LÍQUIDA 300 ML")).toBe("300 l");
		expect(amount("CLARA LÍQUIDA", { packSize: "0.5 l" })).toBe("500 l");
		expect(amount("CLARA LÍQUIDA 300 ML", { quantity: 2 })).toBe("600 l");
		expect(amount("CLARA LÍQUIDA 300 ML", { quantity: null })).toBe("300 l");
		expect(amount("CERVEJA 6X33CL", { quantity: 2 })).toBe("3960 l");
		expect(amount("12 OVOS CLASSE L", { quantity: 2 })).toBe("24 piece");
	});

	it("is the quantity itself on a line sold by kg or l", () => {
		expect(amount("TOMATE KG", { unit: "kg", quantity: 0.514 })).toBe(
			"514000 kg",
		);
		expect(amount("AZEITE A GRANEL", { unit: "l", quantity: 1.5 })).toBe(
			"1500 l",
		);
	});

	it("says when the weight is the drained one", () => {
		expect(amountBought(item("PEPINOS, 670/370G"))).toEqual({
			per: "kg",
			totalInBaseUnit: 370_000,
			drained: true,
		});
	});

	it("is unknown rather than guessed", () => {
		expect(amount("QUEIJO COTTAGE")).toBeNull();
		expect(amount("CENOURA 500 G", { packSize: "" })).toBeNull();
		expect(amount("TOMATE KG", { unit: "kg", quantity: null })).toBeNull();
		expect(amount("CENOURA 500 G", { quantity: 0 })).toBeNull();
		expect(amount("CERVEJA 6X33CL", { quantity: 6 })).toBeNull();
		expect(
			amount("SACOS LIXO 30L", { category: "OTHER", subcategory: "Not Food" }),
		).toBeNull();
	});
});

describe("asPacksSold", () => {
	const sold = (
		rawName: string,
		overrides: Partial<ExtractedReceiptItem>,
		cents = 399,
	) => {
		const { quantity, unit, unitPriceCents } = asPacksSold(
			item(rawName, cents, overrides),
		);
		return [quantity, unit, unitPriceCents];
	};

	it("turns a pack read as its own weight back into a pack", () => {
		const fish = "FILETES PEIXE 400G";
		// The price per kg goes with the weight; the price per pack stays.
		expect(
			sold(fish, { unit: "kg", quantity: 0.4, unitPriceCents: 998 }),
		).toEqual([1, "pieces", null]);
		expect(
			sold(fish, { unit: "kg", quantity: 0.4, unitPriceCents: 399 }),
		).toEqual([1, "pieces", 399]);
		expect(sold("AGUA 6X1.5L", { unit: "l", quantity: 9 })).toEqual([
			1,
			"pieces",
			null,
		]);
	});

	it("needs the price of one to agree before it counts several", () => {
		const two = { unit: "kg" as const, quantity: 0.8 };
		expect(
			sold("FILETES PEIXE 400G", { ...two, unitPriceCents: 399 }, 798),
		).toEqual([2, "pieces", 399]);
		expect(
			sold("FIAMBRE 100G", { unit: "kg", quantity: 0.3, unitPriceCents: 990 }),
		).toEqual([0.3, "kg", 990]);
	});

	it.each([
		["sold loose, near its size", "COUVE 1KG", "kg", 0.986],
		["with no size in the name", "TOMATE KG", "kg", 1],
		["with a size in another measure", "AGUA 1L", "kg", 1],
		["with no weight printed", "COUVE 1KG", "kg", null],
		["already counted", "COUVE 1KG", "pieces", 1],
	] as const)("leaves an item %s", (_, rawName, unit, quantity) => {
		const line = item(rawName, 399, { unit, quantity });
		expect(asPacksSold(line)).toBe(line);
	});

	it("never changes the amount bought", () => {
		const line = item("FILETES PEIXE 400G", 399, { unit: "kg", quantity: 0.4 });
		expect(amountBought(asPacksSold(line))).toEqual(amountBought(line));
	});
});

describe("readTypedPackSize", () => {
	it.each([
		["12 pieces", "12 pieces"],
		["12un", "12 pieces"],
		["12 uds", "12 pieces"],
		["1 piece", "1 piece"],
		["500g", "500 g"],
		[" 1,5 L ", "1.5 l"],
		["0.3 l", "0.3 l"],
		["6x33cl", "6 × 33 cl"],
		["6 * 1.5 l", "6 × 1.5 l"],
		["1/2 l", "1/2 l"],
		["670/370 g", "370 g of 670 g"],
	])("reads %s", (text, label) => {
		expect(readTypedPackSize(text)?.label).toBe(label);
	});

	it.each([
		"",
		"500",
		"g",
		"300 m",
		"0 g",
		"0 pieces",
		"12 pieces 500 g",
		"big",
		"approx 1 kg",
		"500 g x",
		"200 g 300 g",
		"370 g of 1 kg",
		`${"0".repeat(60)}5 g`,
	])("refuses %j", (text) => {
		expect(readTypedPackSize(text)).toBeNull();
	});

	it("reads back every size as it is written", () => {
		for (const name of [
			"A 300 ML",
			"A 0,33L",
			"A 1/2 L",
			"A 6X1.5L",
			"A 33CL X6",
			"A 670/370G",
			"A 4X160/120G",
			"A 25GRS",
			"A 1.500 KG",
			"PD200G",
			"12 OVOS CLASSE L",
		]) {
			const size = readPackSize(name);
			expect(size).not.toBeNull();
			expect(readTypedPackSize(size?.label ?? "")).toEqual(size);
		}
	});
});

describe("editing a size", () => {
	const start = () =>
		createReceiptDraft(
			extractionOf(item("CENOURA EMB. 500 G"), item("QUEIJO COTTAGE")),
		);
	const type = (
		draft: ReturnType<typeof start>,
		id: number,
		packSize: string,
	) => commitItemPackSize(updateItemPackSizeInput(draft, id, packSize), id);
	const shown = (draft: ReturnType<typeof start>, id: number) =>
		packSizeInput(draft.items[id].item);

	it("follows the name until someone types one", () => {
		let draft = updateItemField(start(), 0, "rawName", "CENOURA EMB. 750 G");
		expect(shown(draft, 0)).toBe("750 g");
		draft = type(draft, 0, "1kg");
		expect(shown(draft, 0)).toBe("1 kg");
		draft = updateItemField(draft, 0, "rawName", "CENOURA 250 G");
		expect(shown(draft, 0)).toBe("1 kg");
		expect(storedPackSize(draft.items[0].item)).toBe("1 kg");
	});

	it("takes a size the name doesn't give", () => {
		const draft = type(start(), 1, "180 g");
		expect(storedPackSize(draft.items[1].item)).toBe("180 g");
	});

	it("keeps a cleared size cleared", () => {
		let draft = type(start(), 0, "  ");
		expect(shown(draft, 0)).toBe("");
		draft = updateItemField(draft, 0, "rawName", "CENOURA 250 G");
		expect(shown(draft, 0)).toBe("");
		expect(linePackSize(draft.items[0].item)).toBeNull();
		expect(storedPackSize(draft.items[0].item)).toBe("");
	});

	it("goes back to following the name when it says the same", () => {
		const draft = type(type(start(), 0, "1 kg"), 0, "500g");
		expect(draft.items[0].item.packSize).toBeUndefined();
	});

	it("changes nothing by passing through the field", () => {
		const draft = commitItemPackSize(commitItemPackSize(start(), 0), 1);
		const source = extractionOf(
			item("CENOURA EMB. 500 G"),
			item("QUEIJO COTTAGE"),
		);
		expect(draftMatchesExtraction(draft, source)).toBe(true);
		expect(draftMatchesExtraction(type(draft, 0, "1 kg"), source)).toBe(false);
	});

	it("follows the name of a hand-added item as it is typed", () => {
		let draft = addItem(start());
		expect(shown(draft, 2)).toBe("");
		draft = updateItemField(draft, 2, "rawName", "LEITE 1L");
		expect(shown(draft, 2)).toBe("1 l");
	});

	it("blocks Save on a size that doesn't read, where the line takes one", () => {
		const draft = type(start(), 1, "a tub");
		expect(shown(draft, 1)).toBe("a tub");
		expect(isPackSizeReadable(draft.items[1].item)).toBe(false);
		expect(validateDraft(draft)).toBe(
			"Enter the size of item 2 as a weight, volume or count, like 500 g or 12 pieces",
		);
		const notFood = updateItemField(
			updateItemField(draft, 1, "category", "OTHER"),
			1,
			"subcategory",
			"Not Food",
		);
		expect(validateDraft(notFood)).toBeNull();
	});
});
