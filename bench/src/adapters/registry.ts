/**
 * Looks up an `ExtractionAdapter` by the id half of `--config <id>:<model>`.
 * Each adapter here is built with its real (network-calling) client call —
 * tests construct their own instance via `createOpenAiVisionAdapter`/
 * `createAzureDocIntelligenceAdapter`/... with a fake instead of reaching
 * into this registry.
 */

import { createAnthropicVisionAdapter } from "./anthropic-vision";
import { createAwsTextractAdapter } from "./aws-textract";
import { createAzureDocIntelligenceAdapter } from "./azure-doc-intelligence";
import { createGeminiVisionAdapter } from "./gemini-vision";
import { createLocalOcrAdapter } from "./local-ocr";
import { createOpenAiVisionAdapter } from "./openai-vision";
import { createPdfTextAdapter } from "./pdf-text";
import type { ExtractionAdapter } from "./types";

const adapters: readonly ExtractionAdapter[] = [
	createOpenAiVisionAdapter(),
	createPdfTextAdapter(),
	createAnthropicVisionAdapter(),
	createGeminiVisionAdapter(),
	createAzureDocIntelligenceAdapter(),
	createAwsTextractAdapter(),
	createLocalOcrAdapter(),
];

export const ADAPTER_IDS: readonly string[] = adapters.map((a) => a.id);

export function getAdapter(id: string): ExtractionAdapter | undefined {
	return adapters.find((a) => a.id === id);
}
