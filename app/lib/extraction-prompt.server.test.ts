import { describe, expect, it } from "vitest";
import {
	EXTRACTION_PROMPT_HASH,
	hashPrompt,
} from "~/lib/extraction-prompt.server";

describe("the extraction prompt hash", () => {
	it("is the one every stored bench run records", () => {
		// `bench/src/prompt.test.ts` pins the same value from the bench's side;
		// this is what each `receipt_extractions` row says it was read with.
		expect(EXTRACTION_PROMPT_HASH).toBe("c94cac838173");
	});

	it("takes the bench's form: 12 hex characters of a SHA-256", () => {
		expect(hashPrompt("")).toBe("e3b0c44298fc");
	});
});
