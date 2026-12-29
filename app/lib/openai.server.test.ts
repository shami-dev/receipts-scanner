import { afterEach, describe, expect, it, vi } from "vitest";
import { LABELLED_NAMES } from "../../scripts/labelled-names";
import type { CanonicalLine } from "./extraction-schema";
import {
	buildClassificationPrompt,
	classifiedItems,
	separateDeposits,
} from "./openai.server";
import { LISTED_PRODUCTS, listedProductNamed } from "./product-list";
import { NonPurchaseError } from "./receipt-purchase-check";
import {
	CATEGORY_IDS,
	getSubcategoriesForCategory,
	SUBCATEGORY_NAMES,
} from "./receipt-taxonomy";

const prompt = buildClassificationPrompt("Test Store", ["LEITE", "VINHO"]);
const rules = prompt.slice(prompt.indexOf("Rules:"), prompt.indexOf("Store:"));

describe("buildClassificationPrompt", () => {
	it("gives the whole list, each product under its subcategory", () => {
		const lines = prompt.split("\n");
		for (const category of CATEGORY_IDS) {
			for (const subcategory of getSubcategoriesForCategory(category)) {
				const line = lines.find((each) =>
					each.startsWith(`- ${subcategory}: `),
				);
				expect(line?.split(": ")[1].split(", "), subcategory).toEqual(
					LISTED_PRODUCTS.filter(
						(product) => product.subcategory === subcategory,
					).map(({ name }) => name),
				);
			}
		}
	});

	it("names nothing in its rules that the list doesn't have", () => {
		const cited = [...rules.matchAll(/"([^"]+)"/g)].map(([, name]) => name);
		// A pattern that silently matched nothing would pass the check below.
		expect(cited.length).toBeGreaterThan(10);
		const missing = cited.filter(
			(name) =>
				listedProductNamed(name)?.name !== name &&
				!(SUBCATEGORY_NAMES as readonly string[]).includes(name) &&
				// How "frozen" is printed.
				!["cong", "ultracong"].includes(name),
		);
		expect(missing).toEqual([]);
	});

	it("gives away none of the names the scan is measured on", () => {
		const words = rules.toLowerCase();
		const told = LABELLED_NAMES.filter(([printed]) =>
			words.includes(printed.toLowerCase()),
		);
		// Whole words of the rules' own English, which measure nothing.
		expect(told.map(([printed]) => printed)).toEqual([]);
	});

	it("ends with all that differs per receipt, for the rest to be cached", () => {
		const other = buildClassificationPrompt("Another Store", ["SOPA"]);
		const shared = prompt.slice(0, prompt.indexOf("Store: Test Store"));
		expect(shared.length).toBeGreaterThan(10_000);
		expect(other.startsWith(shared)).toBe(true);
		expect(prompt).toContain(
			"Items (2, so return exactly 2 objects):\n1. LEITE\n2. VINHO",
		);
	});
});

describe("classifiedItems", () => {
	const answer = {
		product: "",
		suggestedName: "",
		suggestedSubcategory: "",
	} as const;
	const classify = (
		printed: string,
		given: Partial<Parameters<typeof classifiedItems>[1][number]>,
	) => classifiedItems([printed], [{ ...answer, ...given }])[0];

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("files a listed product where the list has it", () => {
		expect(classify("ESPONJA", { product: "Cleaning products" })).toEqual({
			category: "OTHER",
			subcategory: "Not Food",
			productType: "Cleaning products",
			pantryRelevant: false,
			scanPick: { productId: "cleaning-products" },
		});
	});

	it.each([
		["other capitals", { product: "cherry TOMATOES" }],
		["a singular", { product: "Cherry tomato" }],
		["a suggestion", { suggestedName: "Cherry tomatoes" }],
		[
			"a suggestion for somewhere else",
			{
				suggestedName: "Cherry tomatoes",
				suggestedSubcategory: "Cans & Jars" as const,
			},
		],
	])("takes a listed product written as %s", (_, given) => {
		expect(classify("T. CHERRY", given)).toMatchObject({
			category: "PRODUCE",
			subcategory: "Fresh Vegetables",
			productType: "Cherry tomatoes",
			scanPick: { productId: "cherry-tomatoes" },
		});
	});

	it("offers to add a product the list doesn't have", () => {
		expect(
			classify("ALHO NEGRO 80G", {
				suggestedName: "Black garlic",
				suggestedSubcategory: "Fresh Vegetables",
			}),
		).toEqual({
			category: "PRODUCE",
			subcategory: "Fresh Vegetables",
			productType: "Black garlic",
			pantryRelevant: true,
			scanPick: {
				productId: null,
				choices: expect.arrayContaining(["garlic"]),
				suggested: {
					name: "Black garlic",
					subcategoryId: "PRODUCE:fresh-vegetables",
				},
			},
		});
	});

	it("does the same with a made-up pick, and leaves the place to a person", () => {
		expect(classify("ALHO NEGRO", { product: "Black  garlic" })).toMatchObject({
			category: "OTHER",
			subcategory: "",
			productType: "Black garlic",
			scanPick: { productId: null, suggested: { name: "Black garlic" } },
		});
	});

	it("marks a suggestion under Not Food as not food", () => {
		expect(
			classify("GUARDA CHUVA", {
				suggestedName: "Umbrella",
				suggestedSubcategory: "Not Food",
			}),
		).toMatchObject({ category: "OTHER", pantryRelevant: false });
	});

	it("leaves everything open for a name that says nothing", () => {
		expect(classify("0014 X", {})).toEqual({
			category: "OTHER",
			subcategory: "",
			productType: "",
			pantryRelevant: true,
			scanPick: { productId: null, choices: [] },
		});
	});

	it("asks about a pick the printed name disagrees with", () => {
		expect(
			classify("QUEIJO COTTAGE", { product: "Greek yogurt" }).scanPick,
		).toEqual({
			productId: "greek-yogurt",
			choices: expect.arrayContaining(["greek-yogurt", "cottage-cheese"]),
		});
	});

	it("says it couldn't read the receipt when an answer is missing", () => {
		const logged = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		expect(() => classifiedItems(["LEITE", "VINHO"], [answer])).toThrow(
			"Couldn't read this receipt. Try again.",
		);
		expect(logged).toHaveBeenCalledExactlyOnceWith(
			"Classification returned 1 items, expected 2",
		);
	});
});

describe("separateDeposits", () => {
	const line = (rawName: string, cents: number, isDeposit?: true) =>
		({
			rawName,
			quantity: 1,
			unit: "pieces",
			unitPriceCents: cents,
			grossPriceCents: cents,
			discountCents: 0,
			totalPriceCents: cents,
			taxClass: "B",
			taxRatePercent: 6,
			...(isDeposit && { isDeposit }),
		}) satisfies CanonicalLine;

	it("keeps deposit lines away from Pass 2 and sums them, signed", () => {
		const { lines, depositCents } = separateDeposits([
			line("AGUA LUSO", 89),
			line("DEPOSITO EMBALAGEM", 10, true),
			line("VALE REEMBOLSO DEPOSITOS", -30, true),
		]);
		expect(lines.map((l) => l.rawName)).toEqual(["AGUA LUSO"]);
		expect(depositCents).toBe(-20);
	});

	it("refuses a slip that is nothing but deposits", () => {
		expect(() =>
			separateDeposits([line("VALE REEMBOLSO DEPOSITOS", -30, true)]),
		).toThrow(NonPurchaseError);
	});
});
