/**
 * The JSON-schema-facing mirror of `canonicalReceiptSchema`, and the mapper
 * back to it — app code now (`app/lib/extraction-openai-schema.ts`), since the
 * app sends the models the same target shape this bench measured. Re-exported
 * here so `openai-client.ts`, `anthropic-client.ts` and `gemini-client.ts`
 * keep importing it by the name they always have.
 */

export {
	mapOpenAiReceipt,
	type OpenAiLine,
	type OpenAiReceipt,
	openaiLineSchema,
	openaiReceiptSchema,
} from "../../../app/lib/extraction-openai-schema";
