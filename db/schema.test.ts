import { describe, expect, it } from "vitest";
import { UNITS } from "../app/lib/reconciliation";
import { receiptItems } from "./schema";

describe("receipt_items.unit", () => {
	it("admits every unit the extraction contract does", () => {
		// Spelled out in the schema so it imports no app code; this keeps the
		// two lists from drifting when a unit is added.
		expect(receiptItems.unit.enumValues).toEqual([...UNITS]);
	});
});
