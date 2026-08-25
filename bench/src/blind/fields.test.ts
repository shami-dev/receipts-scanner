import { describe, expect, it } from "vitest";
import {
	HEADLINE_BLIND_FIELD,
	ORACLE_FREE_FIELDS,
	ORACLE_FREE_LINE_FIELDS,
} from "./fields";

describe("the oracle-free field set", () => {
	it("scores the field the gate is about", () => {
		expect(HEADLINE_BLIND_FIELD).toBe("rawName");
		expect(ORACLE_FREE_LINE_FIELDS).toContain("rawName");
	});

	it("excludes every field an oracle already validates", () => {
		for (const field of [
			"netTotalCents",
			"grossPriceCents",
			"discountCents",
			"totalPaidCents",
			"taxClass",
			"taxRatePercent",
			"ean",
			"quantity",
			"unitPriceCents",
		]) {
			expect(ORACLE_FREE_FIELDS).not.toContain(field);
		}
	});

	it("excludes lineKind, which measured schema convention rather than reading", () => {
		expect(ORACLE_FREE_FIELDS).not.toContain("lineKind");
	});

	it("excludes currency, which is near-constant on a one-country corpus", () => {
		expect(ORACLE_FREE_FIELDS).not.toContain("currency");
	});
});
