import { describe, expect, it } from "vitest";
import { listedProduct, listedProductNamed } from "~/lib/product-list";
import { noPickOf, pickOf } from "~/lib/scan-pick";
import { LABELLED_NAMES } from "../../scripts/labelled-names";

function product(id: string) {
	const found = listedProduct(id);
	if (!found) throw new Error(`${id} isn't on the list.`);
	return found;
}

describe("pickOf", () => {
	it("is sure of a pick the printed name looks like", () => {
		expect(pickOf("QUEIJO COTTAGE", product("cottage-cheese"))).toEqual({
			productId: "cottage-cheese",
		});
	});

	it("is unsure of one it doesn't, and offers both", () => {
		const pick = pickOf("QUEIJO COTTAGE", product("ricotta"));
		expect(pick.productId).toBe("ricotta");
		expect(pick.choices?.[0]).toBe("ricotta");
		expect(pick.choices).toContain("cottage-cheese");
		expect(pick.choices?.length).toBeLessThanOrEqual(4);
	});

	it("doesn't question a pick when the name looks like nothing", () => {
		expect(pickOf("XPTO 14", product("ricotta"))).toEqual({
			productId: "ricotta",
		});
	});

	it("questions 2 of the labelled names when the pick is right", () => {
		const questioned = LABELLED_NAMES.filter(([printed, name]) => {
			const right = listedProductNamed(name);
			return right && pickOf(printed, right).choices !== undefined;
		});
		expect(questioned).toHaveLength(2);
	});
});

describe("noPickOf", () => {
	it("offers the closest listed products beside the suggestion", () => {
		const suggested = {
			name: "Black garlic",
			subcategoryId: "PRODUCE:fresh-vegetables",
		};
		const pick = noPickOf("ALHO NEGRO", suggested);
		expect(pick).toMatchObject({ productId: null, suggested });
		expect(pick.choices).toContain("garlic");
		expect(pick.choices?.length).toBeLessThanOrEqual(3);
	});

	it("offers nothing for a name that says nothing", () => {
		expect(noPickOf("0014", undefined)).toEqual({
			productId: null,
			choices: [],
		});
	});
});
