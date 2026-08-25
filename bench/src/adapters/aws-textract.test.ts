import type { AnalyzeExpenseCommandOutput } from "@aws-sdk/client-textract";
import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import { createAwsTextractAdapter } from "./aws-textract";
import type { AnalyzeExpenseFn } from "./textract-client";
import { TEXTRACT_MAX_BYTES } from "./textract-client";

const jpeg: PreparedInput = {
	kind: "image",
	bytes: new Uint8Array([1, 2, 3]),
	mime: "image/jpeg",
};

const pdf: PreparedInput = {
	kind: "pdf",
	bytes: new Uint8Array([4, 5]),
	mime: "application/pdf",
	textLayer: "LOJA\nTOTAL 1,29",
};

const oversized: PreparedInput = {
	kind: "image",
	bytes: new Uint8Array(TEXTRACT_MAX_BYTES + 1),
	mime: "image/jpeg",
};

const empty = {
	$metadata: {},
	DocumentMetadata: { Pages: 1 },
	ExpenseDocuments: [],
} as AnalyzeExpenseCommandOutput;

const analyzeEmpty: AnalyzeExpenseFn = async () => empty;

const config = { model: "analyze-expense", prompt: null, promptHash: null };

describe("aws-textract adapter", () => {
	it("accepts images and PDFs alike — the API reads both", () => {
		const adapter = createAwsTextractAdapter(analyzeEmpty);
		expect(adapter.accepts(jpeg)).toBe(true);
		expect(adapter.accepts(pdf)).toBe(true);
	});

	it("declines a file over the synchronous API's 10 MB ceiling instead of spending a call on a 400", () => {
		expect(createAwsTextractAdapter(analyzeEmpty).accepts(oversized)).toBe(
			false,
		);
	});

	it("throws if extract is called on an input accepts() would reject", async () => {
		const adapter = createAwsTextractAdapter(async () => {
			throw new Error("should not be called");
		});
		await expect(adapter.extract(oversized, config)).rejects.toThrow(
			/exceeds the .* synchronous limit/,
		);
	});

	it("takes no prompt, and does not need one to run", async () => {
		const adapter = createAwsTextractAdapter(analyzeEmpty);
		expect(adapter.usesPrompt).toBe(false);
		const result = await adapter.extract(jpeg, config);
		expect(result.failure?.kind).toBe("schema");
	});

	it("declares the env it needs so a credential-less run is skipped, not silently empty", () => {
		expect(createAwsTextractAdapter(analyzeEmpty).requiredEnv).toEqual([
			"AWS_REGION",
			"AWS_ACCESS_KEY_ID",
			"AWS_SECRET_ACCESS_KEY",
		]);
	});

	it("can never be pinned, and says so for any model string", () => {
		const adapter = createAwsTextractAdapter(analyzeEmpty);
		expect(adapter.unpinnedReason?.("analyze-expense")).toMatch(
			/exposes no model version to pin/,
		);
		// Not even a date-suffixed name earns a pass — there is nothing to pin to.
		expect(adapter.unpinnedReason?.("analyze-expense-2026-08-25")).toMatch(
			/exposes no model version to pin/,
		);
	});

	it("does not claim the fields its schema cannot express", () => {
		const adapter = createAwsTextractAdapter(analyzeEmpty);
		expect(adapter.discountConvention).toBe("net-only");
		// Its own extra loss over Azure's: no unit, and no time of day.
		expect(adapter.notAttemptedFields).toContain("unit");
		expect(adapter.dateGranularity).toBe("day");
	});

	it("records the mapper version in the adapter version, since the mapper is what changes", () => {
		expect(createAwsTextractAdapter(analyzeEmpty).version).toBe("v1+map-v1");
	});
});
