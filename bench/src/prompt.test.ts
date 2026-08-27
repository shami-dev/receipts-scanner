import { describe, expect, it } from "vitest";
import { hashPrompt } from "./manifest";
import { EXTRACT_PROMPT_FILE, loadExtractPrompt } from "./prompt";

/**
 * The hash every labelled run in `bench/runs/` was produced under. Comparing
 * any two of those numbers — or comparing them to what the app now sends —
 * is only valid while this holds, so an edit to `extract.v1.md` has to break
 * a test rather than quietly reinterpret 34 stored runs.
 *
 * If the prompt genuinely needs to change, that is a new version
 * (`extract.v2.md`) and a re-run, not a new value on this line.
 */
const FROZEN_PROMPT_HASH = "c94cac838173";

describe("the extraction prompt", () => {
	it("is readable at the path manifests record", () => {
		expect(EXTRACT_PROMPT_FILE).toBe("app/lib/prompts/extract.v1.md");
		expect(loadExtractPrompt()).toContain("You are transcribing a single");
	});

	it("still hashes to what every stored run was scored under", () => {
		expect(hashPrompt(loadExtractPrompt())).toBe(FROZEN_PROMPT_HASH);
	});
});
