/**
 * Looks up an `ExtractionAdapter` by the id half of `--config <id>:<model>`.
 * Each adapter here is built with the real (network-calling) `chatParse` —
 * tests construct their own instance via `createOpenAiVisionAdapter`/
 * `createPdfTextAdapter` with a fake instead of reaching into this registry.
 */

import { createAnthropicVisionAdapter } from "./anthropic-vision";
import { createGeminiVisionAdapter } from "./gemini-vision";
import { createOpenAiVisionAdapter } from "./openai-vision";
import { createPdfTextAdapter } from "./pdf-text";
import type { ExtractionAdapter } from "./types";

const adapters: readonly ExtractionAdapter[] = [
	createOpenAiVisionAdapter(),
	createPdfTextAdapter(),
	createAnthropicVisionAdapter(),
	createGeminiVisionAdapter(),
];

export const ADAPTER_IDS: readonly string[] = adapters.map((a) => a.id);

export function getAdapter(id: string): ExtractionAdapter | undefined {
	return adapters.find((a) => a.id === id);
}
