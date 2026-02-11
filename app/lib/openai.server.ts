import OpenAI from "openai";
import { z } from "zod";
import {
	CATEGORY_IDS,
	type CategoryId,
	getSubcategoriesForCategory,
	isValidCategoryId,
	isValidSubcategory,
} from "./receipt-taxonomy";

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

function getOpenAIClient(): OpenAI {
	if (!OPENAI_API_KEY || OPENAI_API_KEY.trim() === "") {
		throw new Error(
			"OPENAI_API_KEY is not set. Add it to your environment to use receipt extraction.",
		);
	}
	return new OpenAI({ apiKey: OPENAI_API_KEY });
}

/* ---------- Extraction JSON schema (Zod) ---------- */

const StoreSchema = z.object({
	name: z.string().min(1),
	address: z.string().nullable(),
});

const ReceiptItemSchema = z.object({
	rawName: z.string(),
	category: z.string().refine(isValidCategoryId, {
		message: `category must be one of: ${CATEGORY_IDS.join(", ")}`,
	}),
	subcategory: z.string().min(1).refine(isValidSubcategory),
	productType: z.string().min(1),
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

function buildExtractionPrompt(): string {
	const categoryList = CATEGORY_IDS.join(", ");
	const subcategoryExamples = CATEGORY_IDS.map(
		(id) =>
			`${id}: ${getSubcategoriesForCategory(id as CategoryId)
				.slice(0, 4)
				.join(", ")}`,
	).join("; ");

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
        "category": "<one of: ${categoryList}>",
        "subcategory": "<specific subcategory name, e.g. from: ${subcategoryExamples}>",
        "productType": "<short human-readable product type>",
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
- category must be exactly one of: ${categoryList}.
- subcategory should be a specific name that fits the category (e.g. Milk, Bread, Vegetables).
- productType is a short human-readable type (e.g. "Whole Milk", "White Bread").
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
 * Parses and validates the model's JSON response into the typed extraction schema.
 * Throws with a descriptive message if validation fails.
 */
function parseAndValidateExtraction(jsonString: string): ExtractedReceipt {
	let parsed: unknown;
	try {
		parsed = JSON.parse(jsonString) as unknown;
	} catch (e) {
		throw new Error(
			`Receipt extraction returned invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
		);
	}

	const result = ReceiptSchema.safeParse(parsed);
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

const EXTRACTION_MODEL = "gpt-4o";

/**
 * Extracts structured receipt data from one or more PDF buffers using OpenAI.
 * Processes files sequentially. Returns one extracted receipt object per PDF.
 * @param files - Array of { filename, data } for each PDF
 * @param _userId - Reserved for future use (e.g. logging); not used by OpenAI
 * @returns Array of validated extraction results, one per file
 */
export async function extractReceiptFromPdf(
	files: { filename: string; data: Buffer }[],
	_userId: string,
): Promise<ExtractedReceipt[]> {
	const client = getOpenAIClient();
	const prompt = buildExtractionPrompt();
	const results: ExtractedReceipt[] = [];

	for (const { filename, data } of files) {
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
						{ type: "text", text: prompt },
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

		const extracted = parseAndValidateExtraction(content);
		results.push(extracted);
	}

	return results;
}
