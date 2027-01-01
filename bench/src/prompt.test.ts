import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	EXTRACTION_PROMPT_VERSION,
	EXTRACTION_PROMPT_VERSIONS,
	type ExtractionPromptVersion,
	extractionPromptFile,
} from "../../app/lib/extraction-prompt-version";
import { hashPrompt } from "./manifest";
import { EXTRACT_PROMPT_FILE, loadExtractPrompt } from "./prompt";

/**
 * The hash each version's runs are produced under. Comparing any two runs of
 * one version — or comparing them to what the app now sends — is only valid
 * while its line holds, so an edit to a prompt file has to break a test rather
 * than quietly reinterpret the runs stored under it. v1 is what all 34 stored
 * labelled runs were scored under.
 *
 * v2 to v4 have no bench run yet, but every `receipt_extractions` row records
 * the hash it was read under — so they are frozen the same way.
 * If a prompt genuinely needs to change, that is a new version
 * (`extract.v5.md`) and a re-run, not a new value on one of these lines.
 */
const FROZEN_PROMPT_HASHES: Record<ExtractionPromptVersion, string> = {
	v1: "c94cac838173",
	v2: "fd7b85de4a8f",
	v3: "3b006e16926f",
	v4: "1a865e71e2f8",
};

function readVersion(version: ExtractionPromptVersion): string {
	return readFileSync(
		join(import.meta.dirname, "..", "..", extractionPromptFile(version)),
		"utf-8",
	);
}

describe("the extraction prompt", () => {
	it("is readable at the path manifests record, for the live version", () => {
		expect(EXTRACT_PROMPT_FILE).toBe(
			`app/lib/prompts/extract.${EXTRACTION_PROMPT_VERSION}.md`,
		);
		expect(loadExtractPrompt()).toContain("You are transcribing a single");
	});

	it.each(
		EXTRACTION_PROMPT_VERSIONS,
	)("%s still hashes to what its runs were scored under", (version) => {
		expect(hashPrompt(readVersion(version))).toBe(
			FROZEN_PROMPT_HASHES[version],
		);
	});
});
