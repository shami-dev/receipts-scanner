import { describe, expect, it } from "vitest";
import {
	EXTRACTION_PROMPT,
	EXTRACTION_PROMPT_HASH,
	hashPrompt,
} from "~/lib/extraction-prompt.server";
import {
	EXTRACTION_PROMPT_VERSION,
	type ExtractionPromptVersion,
	extractionRequestText,
} from "~/lib/extraction-prompt-version";

/** `bench/src/prompt.test.ts` pins the same values from the bench's side. */
const FROZEN_PROMPT_HASHES: Record<ExtractionPromptVersion, string> = {
	v1: "c94cac838173",
	v2: "fd7b85de4a8f",
	v3: "3b006e16926f",
	v4: "1a865e71e2f8",
};

describe("the extraction prompt hash", () => {
	it("is the live version's pinned hash", () => {
		// What each `receipt_extractions` row says it was read with.
		expect(EXTRACTION_PROMPT_HASH).toBe(
			FROZEN_PROMPT_HASHES[EXTRACTION_PROMPT_VERSION],
		);
	});

	it("takes the bench's form: 12 hex characters of a SHA-256", () => {
		expect(hashPrompt("")).toBe("e3b0c44298fc");
	});
});

describe("the live extraction prompt", () => {
	it("is a prompt the bench knows how to read", () => {
		expect(EXTRACTION_PROMPT).toContain("You are transcribing a single");
	});
});

describe("extractionRequestText", () => {
	const now = new Date("2026-10-23T23:30:00Z");

	it("keeps v1's exact message, which never mentions today", () => {
		expect(extractionRequestText("v1", now)).toBe("Extract this receipt.");
	});

	it.each([
		"v2",
		"v3",
		"v4",
	] as const)("gives %s today's UTC date for its date rule", (version) => {
		expect(extractionRequestText(version, now)).toBe(
			"Extract this receipt. Today's date is 2026-10-23.",
		);
	});
});
