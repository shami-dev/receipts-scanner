import type { AnalyzeResultOutput } from "@azure-rest/ai-document-intelligence";
import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import type { AnalyzeFn } from "./azure-client";
import { createAzureDocIntelligenceAdapter } from "./azure-doc-intelligence";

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

const emptyResult = {
	apiVersion: "2024-11-30",
	modelId: "prebuilt-receipt",
	stringIndexType: "textElements",
	content: "",
	pages: [{ pageNumber: 1, spans: [] }],
	documents: [],
} as unknown as AnalyzeResultOutput;

const analyzeEmpty: AnalyzeFn = async () => emptyResult;

describe("azure-doc-intelligence adapter", () => {
	it("accepts images and PDFs alike — the service reads both natively", () => {
		const adapter = createAzureDocIntelligenceAdapter(analyzeEmpty);
		expect(adapter.accepts(jpeg)).toBe(true);
		expect(adapter.accepts(pdf)).toBe(true);
	});

	it("sends a PDF as the file itself, not as its probed text layer", async () => {
		let seen: Parameters<AnalyzeFn>[0] | undefined;
		const adapter = createAzureDocIntelligenceAdapter(async (params) => {
			seen = params;
			return emptyResult;
		});
		await adapter.extract(pdf, {
			model: "prebuilt-receipt@2024-11-30",
			prompt: null,
			promptHash: null,
		});
		expect(seen?.bytes).toEqual(new Uint8Array([4, 5]));
	});

	it("takes no prompt, and does not need one to run", async () => {
		const adapter = createAzureDocIntelligenceAdapter(analyzeEmpty);
		expect(adapter.usesPrompt).toBe(false);
		const result = await adapter.extract(jpeg, {
			model: "prebuilt-receipt@2024-11-30",
			prompt: null,
			promptHash: null,
		});
		// An empty document list is a schema failure, not a crash on the null prompt.
		expect(result.failure?.kind).toBe("schema");
	});

	it("declares the env it needs so a keyless run is skipped, not silently empty", () => {
		expect(createAzureDocIntelligenceAdapter(analyzeEmpty).requiredEnv).toEqual(
			[
				"AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT",
				"AZURE_DOCUMENT_INTELLIGENCE_KEY",
			],
		);
	});

	it("treats an API-versioned model as pinned and a bare model id as not", () => {
		const adapter = createAzureDocIntelligenceAdapter(analyzeEmpty);
		expect(adapter.unpinnedReason?.("prebuilt-receipt@2024-11-30")).toBeNull();
		expect(adapter.unpinnedReason?.("prebuilt-receipt")).toMatch(
			/pins no API version/,
		);
	});

	it("does not claim the fields its schema cannot express", () => {
		const adapter = createAzureDocIntelligenceAdapter(analyzeEmpty);
		expect(adapter.discountConvention).toBe("net-only");
		expect(adapter.notAttemptedFields).toEqual([
			"taxClass",
			"taxRatePercent",
			"storeSection",
			"ean",
			"lineKind",
			"totalSavingsCents",
			"basketDiscountCents",
		]);
		// It has a TransactionTime field, so a missed time is a real miss here.
		expect(adapter.dateGranularity).toBe("second");
		// And it does report a unit, unlike Textract.
		expect(adapter.notAttemptedFields).not.toContain("unit");
	});

	it("records the mapper version in the adapter version, since the mapper is what changes", () => {
		expect(createAzureDocIntelligenceAdapter(analyzeEmpty).version).toBe(
			"v1+map-v1",
		);
	});
});
