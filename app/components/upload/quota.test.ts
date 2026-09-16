import { describe, expect, it } from "vitest";
import { scansLeftLabel } from "~/components/upload/quota";

describe("quota labels", () => {
	it("spells out the allowance in full", () => {
		expect(scansLeftLabel(47, 50)).toBe("47 of 50 scans left today");
	});
});
