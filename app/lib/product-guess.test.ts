import { describe, expect, it } from "vitest";
import { guessProducts } from "~/lib/product-guess";
import { LABELLED_NAMES } from "../../scripts/labelled-names";

const names = (printed: string, limit?: number) =>
	guessProducts(printed, limit).map(({ product }) => product.name);

describe("guessProducts", () => {
	it("puts the right product first for 113 of the labelled names, and in the first three for 120", () => {
		const first = LABELLED_NAMES.filter(
			([printed, product]) => names(printed)[0] === product,
		);
		const amongThree = LABELLED_NAMES.filter(([printed, product]) =>
			names(printed).includes(product),
		);
		expect(LABELLED_NAMES).toHaveLength(123);
		expect(first).toHaveLength(113);
		expect(amongThree).toHaveLength(120);
	});

	it("ignores sizes, counts and accents", () => {
		expect(names("LIMAO 4 UN")[0]).toBe("Lemons");
		expect(names("limão 500 g")[0]).toBe("Lemons");
	});

	it("reads words that are cut short", () => {
		expect(names("MANT.250G")[0]).toBe("Butter");
	});

	it("has nothing to say about a name with no words in it", () => {
		expect(guessProducts("")).toEqual([]);
		expect(guessProducts("500G X4")).toEqual([]);
		expect(guessProducts("ZQXWV")).toEqual([]);
	});

	it("returns as many as asked for, best first", () => {
		const guesses = guessProducts("QUEIJO", 4);
		expect(guesses).toHaveLength(4);
		const scores = guesses.map(({ score }) => score);
		expect(scores).toEqual([...scores].sort((a, b) => b - a));
	});
});
