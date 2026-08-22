import OpenAI from "openai";
import { z } from "zod";
import { requireOpenAIEnv } from "./env.server";
import {
	CATEGORY_IDS,
	type CategoryId,
	getSubcategoriesForCategory,
	isValidCategoryId,
	isValidSubcategory,
} from "./receipt-taxonomy";

function getOpenAIClient(): OpenAI {
	return new OpenAI({ apiKey: requireOpenAIEnv().OPENAI_API_KEY });
}

/* ---------- Pass 1: extraction (only what's printed on the receipt) ---------- */

const StoreSchema = z.object({
	name: z.string().min(1),
	address: z.string().nullable(),
});

const ExtractedItemSchema = z.object({
	rawName: z.string(),
	quantity: z.number().nonnegative(),
	unitPriceCents: z.number().int().nonnegative(),
	totalPriceCents: z.number().int().nonnegative(),
});

// Accept ISO 8601 full datetime or date-only (YYYY-MM-DD)
const isoDateString = z
	.string()
	.min(1)
	.refine((s) => /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/i.test(s), {
		message:
			"transactionDate must be ISO 8601 (e.g. 2024-01-15 or 2024-01-15T12:00:00.000Z)",
	});

const ExtractionSchema = z.object({
	store: StoreSchema,
	receipt: z.object({
		transactionDate: isoDateString,
		totalPaidCents: z.number().int().nonnegative(),
		currency: z.literal("EUR"),
		items: z.array(ExtractedItemSchema).min(1),
	}),
});

type RawExtraction = z.infer<typeof ExtractionSchema>;

function buildExtractionPrompt(): string {
	return `You are a receipt data extraction assistant. Analyze the provided receipt PDF and return a single JSON object with this exact structure (no markdown, no code fence):

{
  "store": {
    "name": "<store name as shown>",
    "address": "<full address or null if not present>"
  },
  "receipt": {
    "transactionDate": "<ISO 8601 date of transaction, e.g. 2024-01-15T12:30:00.000Z>",
    "totalPaidCents": <total amount paid as integer cents, e.g. 1050 for 10.50>,
    "currency": "EUR",
    "items": [
      {
        "rawName": "<exact line text from receipt>",
        "quantity": <number, e.g. 1 or 0.5 for half kilo>,
        "unitPriceCents": <integer cents per unit>,
        "totalPriceCents": <integer cents for this line>
      }
    ]
  }
}

Rules:
- Treat the entire PDF as a single receipt. If multiple receipts appear, use the main one or the first.
- All monetary values must be integers in cents (e.g. €10.50 → 1050). No decimals in prices.
- quantity can be a float (e.g. 0.5 for 500g).
- transactionDate must be ISO 8601 (YYYY-MM-DD or full datetime with Z).
- rawName is the product description text only, without prices, quantities, currency symbols, or trailing letters like A/B. For example: "PAO TRIGO DA AVO 0,59 B" → rawName: "PAO TRIGO DA AVO".
- When an item line is immediately followed by a promotion/discount line (e.g. "Promoção Lidl Plus -0,59"), treat the promotion as a discount on that item, NOT as a separate item.
- For such cases:
  - Use the **final price paid after all discounts** for 'unitPriceCents' and 'totalPriceCents'.
  - Do NOT create a separate item for the promotion line.
- Examples:
  - "PAO TRIGO DA AVO 0,59 B"
  "Promoção Lidl Plus -0,59"
  → one item with totalPriceCents = 0.
  - "BISCOITOS DE AMENDOA 1,89 A"
  "Promoção Lidl Plus -0,28"
  → one item with totalPriceCents = 161 (1.61 EUR).
- Return only the JSON object, no other text.`;
}

/**
 * Parses and validates the model's Pass 1 (extraction) response.
 * Throws with a descriptive message if validation fails.
 */
function parseAndValidateExtraction(jsonString: string): RawExtraction {
	let parsed: unknown;
	try {
		parsed = JSON.parse(jsonString) as unknown;
	} catch (e) {
		throw new Error(
			`Receipt extraction returned invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
		);
	}

	const result = ExtractionSchema.safeParse(parsed);
	if (!result.success) {
		const issues = result.error.issues
			.map((i) => `${i.path.join(".")}: ${i.message}`)
			.join("; ");
		throw new Error(`Receipt extraction validation failed: ${issues}`);
	}

	const data = result.data;
	// Sanity checks
	if (data.receipt.totalPaidCents < 0) {
		throw new Error("Receipt totalPaidCents must be non-negative.");
	}
	const itemsTotal = data.receipt.items.reduce(
		(sum, i) => sum + i.totalPriceCents,
		0,
	);
	// Allow small rounding difference (e.g. 1 cent)
	if (Math.abs(itemsTotal - data.receipt.totalPaidCents) > 1) {
		// Warn but don't fail; receipt totals sometimes include taxes or rounding
		console.warn(
			`Receipt items sum (${itemsTotal} cents) does not match totalPaidCents (${data.receipt.totalPaidCents}).`,
		);
	}
	return data;
}

/* ---------- Pass 2: classification (cheap, text-only, over stored strings) ---------- */

const ClassifiedItemSchema = z.object({
	category: z.string().refine(isValidCategoryId, {
		message: `category must be one of: ${CATEGORY_IDS.join(", ")}`,
	}),
	subcategory: z.string().min(1).refine(isValidSubcategory),
	productType: z.string().min(1),
});

const ClassificationSchema = z.object({
	items: z.array(ClassifiedItemSchema).min(1),
});

type ClassifiedItem = z.infer<typeof ClassifiedItemSchema>;

function buildClassificationPrompt(rawNames: string[]): string {
	const categoryList = CATEGORY_IDS.join(", ");
	const subcategoryExamples = CATEGORY_IDS.map(
		(id) =>
			`${id}: ${getSubcategoriesForCategory(id as CategoryId)
				.slice(0, 4)
				.join(", ")}`,
	).join("; ");

	const numberedItems = rawNames
		.map((name, i) => `${i + 1}. ${name}`)
		.join("\n");

	return `You are a grocery receipt classification assistant. Classify each of the following product names into the store taxonomy below. Return a single JSON object with this exact structure (no markdown, no code fence):

{
  "items": [
    {
      "category": "<one of: ${categoryList}>",
      "subcategory": "<specific subcategory name, e.g. from: ${subcategoryExamples}>",
      "productType": "<short human-readable product type>"
    }
  ]
}

Rules:
- Return exactly ${rawNames.length} objects in "items", one per product below, in the same order.
- category must be exactly one of: ${categoryList}.
- subcategory should be a specific name that fits the category (e.g. Milk, Bread, Vegetables).
- productType is a short human-readable type (e.g. "Whole Milk", "White Bread").
- Return only the JSON object, no other text.

Products (${rawNames.length} total):
${numberedItems}`;
}

/**
 * Parses and validates the model's Pass 2 (classification) response, and
 * checks it classified exactly one item per product sent.
 */
function parseAndValidateClassification(
	jsonString: string,
	expectedCount: number,
): ClassifiedItem[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(jsonString) as unknown;
	} catch (e) {
		throw new Error(
			`Receipt classification returned invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
		);
	}

	const result = ClassificationSchema.safeParse(parsed);
	if (!result.success) {
		const issues = result.error.issues
			.map((i) => `${i.path.join(".")}: ${i.message}`)
			.join("; ");
		throw new Error(`Receipt classification validation failed: ${issues}`);
	}

	if (result.data.items.length !== expectedCount) {
		throw new Error(
			`Receipt classification returned ${result.data.items.length} items, expected ${expectedCount}.`,
		);
	}

	return result.data.items;
}

/* ---------- Combined public shape (unchanged by the split) ---------- */

const ReceiptItemSchema = ExtractedItemSchema.merge(ClassifiedItemSchema);

const ReceiptSchema = z.object({
	store: StoreSchema,
	receipt: z.object({
		transactionDate: isoDateString,
		totalPaidCents: z.number().int().nonnegative(),
		currency: z.literal("EUR"),
		items: z.array(ReceiptItemSchema).min(1),
	}),
});

export type ExtractedStore = z.infer<typeof StoreSchema>;
export type ExtractedReceiptItem = z.infer<typeof ReceiptItemSchema>;
export type ExtractedReceipt = z.infer<typeof ReceiptSchema>;

// Multimodal: reads the PDF itself. Only Pass 1 needs this, and only Pass 1
// pays multimodal prices.
const EXTRACTION_MODEL = "gpt-4o";
// Text-only: reasons about already-extracted strings, so a cheaper model
// suffices. Kept separate so the two passes can be swapped/benchmarked independently.
const CLASSIFICATION_MODEL = "gpt-4o-mini";

async function extractOneReceipt(
	client: OpenAI,
	filename: string,
	data: Buffer,
): Promise<RawExtraction> {
	const base64 = data.toString("base64");
	const fileData = `data:application/pdf;base64,${base64}`;

	const completion = await client.chat.completions.create({
		model: EXTRACTION_MODEL,
		messages: [
			{
				role: "user",
				content: [
					{
						type: "file",
						file: {
							filename: filename || "receipt.pdf",
							file_data: fileData,
						},
					},
					{ type: "text", text: buildExtractionPrompt() },
				],
			},
		],
		response_format: { type: "json_object" },
	});

	const content = completion.choices[0]?.message?.content;
	if (!content || typeof content !== "string") {
		throw new Error(
			`OpenAI returned no content for file "${filename}". Please try again.`,
		);
	}

	return parseAndValidateExtraction(content);
}

async function classifyItems(
	client: OpenAI,
	rawNames: string[],
): Promise<ClassifiedItem[]> {
	const completion = await client.chat.completions.create({
		model: CLASSIFICATION_MODEL,
		messages: [{ role: "user", content: buildClassificationPrompt(rawNames) }],
		response_format: { type: "json_object" },
	});

	const content = completion.choices[0]?.message?.content;
	if (!content || typeof content !== "string") {
		throw new Error(
			"OpenAI returned no content for item classification. Please try again.",
		);
	}

	return parseAndValidateClassification(content, rawNames.length);
}

/**
 * Extracts structured receipt data from one or more PDF buffers using OpenAI.
 * Two passes per file: Pass 1 reads the PDF for what's literally printed
 * (store, items, prices, date, total); Pass 2 classifies each item's raw name
 * into the taxonomy over text only, so it can later be improved and re-run
 * without re-reading any PDF. Processes files sequentially.
 * @param files - Array of { filename, data } for each PDF
 * @param _userId - Reserved for future use (e.g. logging); not used by OpenAI
 * @returns Array of validated extraction results, one per file
 */
export async function extractReceiptFromPdf(
	files: { filename: string; data: Buffer }[],
	_userId: string,
): Promise<ExtractedReceipt[]> {
	const client = getOpenAIClient();
	const results: ExtractedReceipt[] = [];

	for (const { filename, data } of files) {
		const extraction = await extractOneReceipt(client, filename, data);
		const classifications = await classifyItems(
			client,
			extraction.receipt.items.map((item) => item.rawName),
		);

		const items: ExtractedReceiptItem[] = extraction.receipt.items.map(
			(item, i) => ({
				...item,
				...classifications[i],
			}),
		);

		results.push({
			store: extraction.store,
			receipt: { ...extraction.receipt, items },
		});
	}

	return results;
}
