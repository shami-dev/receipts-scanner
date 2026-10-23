import { describe, expect, it } from "vitest";
import { quantityLabel } from "./quantity-label";

describe("quantityLabel", () => {
	it("counts a line of several pieces, and says nothing for one", () => {
		expect(quantityLabel({ quantity: 2, unit: "pieces" })).toBe("×2");
		expect(quantityLabel({ quantity: 1, unit: "pieces" })).toBeUndefined();
		expect(quantityLabel({ quantity: null, unit: "pieces" })).toBeUndefined();
	});

	it("prints the weight or volume of a measured line", () => {
		expect(quantityLabel({ quantity: 1.24, unit: "kg" })).toBe("1.24 kg");
		expect(quantityLabel({ quantity: 1.5, unit: "l" })).toBe("1.5 l");
	});

	it("invents no amount when the receipt printed none", () => {
		expect(quantityLabel({ quantity: null, unit: "kg" })).toBeUndefined();
		expect(quantityLabel({ quantity: null, unit: "l" })).toBeUndefined();
	});
});
