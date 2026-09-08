import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type {
	ResponseInputContent,
	ResponseInputImage,
} from "openai/resources/responses/responses";
import { z } from "zod";
import { requireOpenAIEnv } from "./env.server";
import {
	mapOpenAiReceipt,
	openaiReceiptSchema,
} from "./extraction-openai-schema";
import { EXTRACTION_PROMPT } from "./extraction-prompt.server";
import {
	type CanonicalLine,
	type CanonicalReceipt,
	toReconciliationReceipt,
} from "./extraction-schema";
import {
	NON_RECEIPT_MESSAGE,
	shouldRefuseAsNonPurchase,
} from "./receipt-purchase-check";
import {
	RECEIPT_KIND_DEFINITIONS,
	RECEIPT_KINDS,
	type ReceiptKind,
} from "./receipt-relevance";
import {
	CATEGORY_IDS,
	type CategoryId,
	canonicalizeSubcategory,
	getSubcategoriesForCategory,
} from "./receipt-taxonomy";
import { type ReconciliationResult, reconcileReceipt } from "./reconciliation";

/**
 * How long one model call may take before the SDK gives up, and how many times
 * it may try again.
 *
 * The adopted extraction config is slow: its own bench artifacts run 9.9s to
 * 76.7s per receipt (p50 20.0s), against roughly 5s for the `gpt-4o` call it
 * replaces — and `extractReceiptFromFile` then makes a second call to classify.
 * The SDK's defaults (600s, 2 retries) would let a single upload sit for tens
 * of minutes behind a platform timeout that fires long before, so a slow call
 * ends as this app's own error message rather than a 504 the user cannot read.
 *
 * The ceiling above this one is the serverless function's own limit, which is a
 * Vercel project setting rather than anything in this repo. Worst case here is
 * `timeout x (retries + 1)` per call, twice per receipt; that has to stay under
 * it, so raising either number means raising the platform limit first.
 */
const OPENAI_TIMEOUT_MS = 90_000;
const OPENAI_MAX_RETRIES = 1;

function getOpenAIClient(): OpenAI {
	return new OpenAI({
		apiKey: requireOpenAIEnv().OPENAI_API_KEY,
		timeout: OPENAI_TIMEOUT_MS,
		maxRetries: OPENAI_MAX_RETRIES,
	});
}

/** The only currency the dashboard can add up — see `app/lib/format.ts`. */
const APP_CURRENCY = "EUR";

/**
 * Turns a Zod failure into something a person can read.
 *
 * Both `responses.parse` (when the model's output misses the wire schema) and
 * `mapOpenAiReceipt` (when it misses the canonical one) throw `ZodError`, whose
 * `message` in Zod 4 is the full issue list as pretty-printed JSON. `upload.tsx`
 * shows a failed extraction's `message` to the user verbatim, so letting one
 * through puts kilobytes of JSON on the screen. The detail still reaches the
 * logs, where it is useful.
 */
async function withReadableSchemaError<T>(
	filename: string,
	run: () => Promise<T>,
): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof z.ZodError) {
			console.error(
				`extraction schema failure for "${filename}":`,
				error.issues,
			);
			throw new Error(
				`Could not read "${filename}" — the extraction did not match the expected shape. Please try again.`,
			);
		}
		throw error;
	}
}

/* ---------- Pass 1: extraction (only what's printed on the receipt) ---------- */

/**
 * Pass 1 is not defined here. Its prompt (`app/lib/prompts/extract.v1.md`),
 * its wire schema (`extraction-openai-schema.ts`) and the canonical contract
 * behind it (`extraction-schema.ts`) are the same modules the bench runs, so
 * "what the bench measured" and "what the app sends" cannot drift apart. The
 * only thing left here is the call.
 */

/* ---------- Pass 2: classification (cheap, text-only, over stored strings) ---------- */

const ClassifiedItemSchema = z
	.object({
		category: z.enum(CATEGORY_IDS),
		subcategory: z.string().min(1),
		productType: z.string().min(1),
		/**
		 * Whether this line is the kind of thing the grocery insights are
		 * about. A sweater on a Lidl receipt is a real purchase on a real
		 * grocery receipt, and it is not food — flagged here so it can be
		 * shown at review and left out of the Mirror, never dropped.
		 */
		pantryRelevant: z.boolean(),
	})
	.strict();

/**
 * Relevance sits alongside the per-item classifications rather than in a call
 * of its own: Pass 2 is already reading every product name on the receipt,
 * which — with the store name — is the whole evidence a kind judgement has.
 * So this costs no extra call and no extra latency.
 */
const ClassificationSchema = z
	.object({
		receiptKind: z.enum(RECEIPT_KINDS),
		pantryRelevant: z.boolean(),
		/**
		 * Whether this is a purchase receipt at all. False for a coupon,
		 * discount voucher, loyalty statement or marketing insert printed on
		 * the same paper — see `receipt-purchase-check.ts`. Pass 1's `items` is
		 * `.min(1)`, so a slip like that still arrives with a hallucinated line;
		 * this is the field that catches it.
		 */
		isPurchase: z.boolean(),
		items: z.array(ClassifiedItemSchema).min(1),
	})
	.strict();

type ClassifiedItem = z.infer<typeof ClassifiedItemSchema>;

/** Pass 2's whole answer: the receipt's own relevance plus one row per line. */
export type ReceiptClassification = {
	receiptKind: ReceiptKind;
	pantryRelevant: boolean;
	isPurchase: boolean;
	items: ClassifiedItem[];
};

/**
 * The vocabulary is given in full, not as the four-item sample it used to be.
 * A model shown "e.g. Milk, Cheese, Yogurt, Butter" invents a name whenever
 * the right one happens to sit outside the sample, and every invention is a
 * subcategory row that splits a total. Shown the whole list, it picks from it,
 * and the proposals that remain are the ones that mean something — a genuine
 * gap rather than an artefact of truncation.
 */
function buildClassificationPrompt(
	storeName: string,
	rawNames: string[],
): string {
	const categoryList = CATEGORY_IDS.join(", ");
	const vocabulary = CATEGORY_IDS.map(
		(id) =>
			`- ${id}: ${getSubcategoriesForCategory(id as CategoryId).join(", ")}`,
	).join("\n");

	const kindList = RECEIPT_KINDS.map(
		(kind) => `- ${kind}: ${RECEIPT_KIND_DEFINITIONS[kind]}`,
	).join("\n");

	const numberedItems = rawNames
		.map((name, i) => `${i + 1}. ${name}`)
		.join("\n");

	return `You are a grocery receipt classification assistant. Classify the receipt below, and each of its product names, into the store taxonomy. Return a single JSON object with this exact structure (no markdown, no code fence):

{
  "receiptKind": "<one of the receipt kinds below>",
  "pantryRelevant": <true or false for the receipt as a whole>,
  "isPurchase": <true or false — is this a purchase receipt at all>,
  "items": [
    {
      "category": "<one of: ${categoryList}>",
      "subcategory": "<a subcategory name from the vocabulary for that category>",
      "productType": "<short human-readable product type>",
      "pantryRelevant": <true or false for this line>
    }
  ]
}

Receipt kinds:
${kindList}

Subcategory vocabulary, by category:
${vocabulary}

Rules:
- Return exactly ${rawNames.length} objects in "items", one per product below, in the same order.
- category must be exactly one of: ${categoryList}.
- Classify what the product physically is, not what one word inside its name sounds like. Receipt names are abbreviated and often not in English; a single token is often a variety, brand, flavour, shape or scent rather than the product itself. Read the whole name together with the store before you choose.
  - "T. CHERRY", "CHERRY NEGRO" and the like are a variety of tomato — PROD / Vegetables, not BEVERAGES / Juice.
  - Names such as "cream crackers" (PANTRY / Snacks), "cream soda" (BEVERAGES / Soft Drinks), "coconut milk" and "peanut butter" (PANTRY) are named after a taste or texture; file them by what they are, not by the word.
  - A fruit or flavour word on a snack, yogurt, drink or dessert names the flavour, not the aisle: "strawberry yogurt" is DAIRY / Yogurt, "lemon cookies" are BAKERY / Cookies.
- Most receipt names are terse and abbreviated — that alone is not a reason to give up. Use the store and the whole name to make your best single guess at the category even when you are not fully certain. Only when a name carries no usable signal at all (a bare code, a lone ambiguous token) fall back to category OTHER, subcategory "Uncategorized".
- subcategory must be taken from the vocabulary listed above for the category you chose. Only if no name in that list fits the product may you propose a different one — write it as a short singular-or-plural noun phrase in the same style as the list.
- productType is a short human-readable type (e.g. "Whole Milk", "White Bread").
- receiptKind describes the shop, judged from the store name and the products together. Prefer the store name when the two disagree.
- "isPurchase" is true when the receipt records goods or services actually bought — line items with an amount paid. It is false for a coupon, discount voucher, loyalty or points statement, gift-card balance, address-update slip or marketing insert, even when it is printed on receipt paper with a store name and header and the products below read like real items.
- The receipt's "pantryRelevant" is true when this is a shopping trip for food, drink or household provisions to take home — a grocery or variety store, and also a bakery or pharmacy run. It is false for a meal eaten or taken away, a fuel or fare receipt, and a shopping trip that bought no provisions at all.
- An item's "pantryRelevant" is true when the product itself is food, drink, or a household or personal-care consumable. It is false for clothing, homeware, electronics, toys, stationery, tobacco, lottery tickets, gift cards, bags, deposits, and any non-purchase line. Judge every line on its own: a grocery receipt can hold a non-food item, and a restaurant receipt's lines are still food.
- Return only the JSON object, no other text.

Store: ${storeName}

Products (${rawNames.length} total):
${numberedItems}`;
}

/**
 * The two things the structured-output schema cannot guarantee on its own: that
 * there is exactly one classification per product sent (it depends on the
 * input, not the shape), and that each subcategory is a name at all.
 *
 * Canonicalisation happens here too, so the draft a user reviews already reads
 * `Produce` rather than whatever casing the model chose. Being *outside* the
 * vocabulary is explicitly not a failure: the model is allowed to propose, and
 * the review screen shows the proposal as one. Only a subcategory with nothing
 * to key on — blank, or pure punctuation — is unusable, and that is a broken
 * response rather than a proposal.
 */
function validateClassification(
	items: ClassifiedItem[],
	expectedCount: number,
): ClassifiedItem[] {
	if (items.length !== expectedCount) {
		throw new Error(
			`Receipt classification returned ${items.length} items, expected ${expectedCount}.`,
		);
	}
	return items.map((item) => {
		const subcategory = canonicalizeSubcategory(
			item.category,
			item.subcategory,
		);
		if (subcategory === null) {
			throw new Error(
				`Receipt classification returned an unusable subcategory: "${item.subcategory}".`,
			);
		}
		return { ...item, subcategory: subcategory.name };
	});
}

/* ---------- Combined public shape ---------- */

/**
 * A store as the app records it. The extraction contract requires an address
 * (a receipt that prints none is a transcription the model should not be
 * inventing), but `stores.address` has always been nullable and the review
 * screen lets a user clear it — so the app's own shape stays wider than the
 * model's.
 */
export type ExtractedStore = { name: string; address: string | null };

/**
 * One reviewable line: everything the receipt printed, plus where Pass 2 filed
 * it. The money on it is still the receipt's own decomposition —
 * `grossPriceCents - discountCents === totalPriceCents` — and is reduced to
 * the two net columns `receipt_items` stores in `receipts.server.ts`, at the
 * moment of writing and nowhere earlier.
 */
export type ExtractedReceiptItem = CanonicalLine & ClassifiedItem;

export type ExtractedReceipt = {
	store: ExtractedStore;
	receipt: {
		transactionDate: string;
		totalPaidCents: number;
		currency: string;
		/** What kind of shop this receipt is from — Pass 2's judgement. */
		receiptKind: ReceiptKind;
		/**
		 * Whether the receipt as a whole belongs in the grocery insights.
		 * A flag, never a gate: a restaurant receipt is still saved in full,
		 * because "eating out vs cooking at home" is a feature that needs it.
		 */
		pantryRelevant: boolean;
		/**
		 * Whether Pass 2 read this as a purchase receipt at all, rather than a
		 * coupon or information slip. The corroborated "no" (nothing paid) is
		 * refused before it ever gets here — see `receipt-purchase-check.ts` —
		 * so a `false` that reaches review is Pass 2's unaided suspicion about a
		 * receipt with a real total, shown there as a dismissible cue. Stored on
		 * the pending row (the whole `extracted` blob is), but — like
		 * `reconciliation` below — dropped on save and never written to the
		 * `receipts` table. Optional: a pending row written before this field
		 * existed and replayed now has no value, so read it `=== false`.
		 */
		isPurchase?: boolean;
		items: ExtractedReceiptItem[];
		/**
		 * An unattributable basket-level discount the receipt printed with no
		 * line to hang it on. The `total` oracle subtracts it before comparing
		 * the lines to what was paid, so the review screen's live cue needs it
		 * carried through — `CanonicalReceipt` has it, and it would otherwise be
		 * dropped here. Nothing at persistence time reads it. Optional: absent
		 * on the common receipt, and on rows persisted before this field existed.
		 */
		basketDiscountCents?: number;
		/**
		 * The four-oracle arithmetic check over the receipt's own printed
		 * numbers, from `reconcileReceipt`. Optional because rows persisted
		 * before this field existed have no value here — always read with
		 * `?? []` on `.failures`, never assume presence. A snapshot from
		 * extraction time: the review screen re-runs the check live instead.
		 */
		reconciliation?: ReconciliationResult;
	};
};

/**
 * Multimodal: reads the file itself. `openai-vision:gpt-5.4-mini-2026-03-17` at
 * `medium` effort / `low` verbosity is the accuracy pick of
 * `bench/results/dev-shortlist.md`: 97.7% `lineF1` (mean of 3) against
 * `gpt-4o`'s 71.0%, at $0.0250 a receipt instead of $0.0101.
 *
 * Those are **dev** numbers, on 13 receipts. This config has never been sent to
 * the held-out test split — the only configs that have are the `gpt-4o`
 * baseline (78.2% there, not 71.0%) and the two routed objectives, whose
 * accuracy/value gap did not survive a paired bootstrap
 * (`bench/results/held-out-test.md` — measured against routing table
 * `7d19bed24f7a`, since superseded by a re-derivation that moved the
 * `large-photo` accuracy route; that report's own banner says so).
 * The routed table itself is not what ships:
 * two of its routes shell out to `tesseract`/`pdftotext`, which Vercel has not
 * got.
 *
 * Pinned to a dated snapshot, never the floating `gpt-5.4-mini` alias: an alias
 * silently re-points and every number above would then describe a different
 * model.
 */
const EXTRACTION_MODEL = "gpt-5.4-mini-2026-03-17";
const EXTRACTION_REASONING_EFFORT = "medium";
const EXTRACTION_VERBOSITY = "low";
// Text-only: reasons about already-extracted strings, so a cheaper model
// suffices. Kept separate so the two passes can be swapped/benchmarked
// independently — and dated for the same reason as the extraction model, even
// though nothing has measured this pass yet.
const CLASSIFICATION_MODEL = "gpt-4o-mini-2024-07-18";

/**
 * `detail: "original"` lifts the image past the 2048px / 2,500-patch ceiling
 * `"high"` imposes, which is what stopped tall app-share receipts from
 * arriving as ~246px of mush. Only the `gpt-5.4`/`5.5`/`5.6` families define
 * that value, so it is tied to `EXTRACTION_MODEL` above — a model constant
 * from an older family has to drop back to `"auto"`.
 */
function imageContent(base64: string, mimeType: string): ResponseInputImage {
	return {
		type: "input_image",
		image_url: `data:${mimeType};base64,${base64}`,
		detail: "original",
	};
}

async function extractOneReceipt(
	client: OpenAI,
	filename: string,
	data: Buffer,
	mimeType: string,
): Promise<{
	receipt: CanonicalReceipt;
	reconciliation: ReconciliationResult;
}> {
	const base64 = data.toString("base64");

	// Images take the measured path. PDFs do not: the bench's `openai-vision`
	// adapter accepts images only, so nothing behind the numbers above says how
	// this model reads a PDF, and `detail: "original"` — the whole reason for
	// the Responses API — applies to `input_image` alone. Sending them here
	// keeps the app's existing PDF support working; measuring it is separate
	// work. HEIC is never passed here, since callers convert it to JPEG first.
	const fileContent: ResponseInputContent =
		mimeType === "application/pdf"
			? {
					type: "input_file",
					filename: filename || "receipt.pdf",
					file_data: `data:application/pdf;base64,${base64}`,
				}
			: imageContent(base64, mimeType);

	const response = await withReadableSchemaError(filename, () =>
		client.responses.parse({
			model: EXTRACTION_MODEL,
			instructions: EXTRACTION_PROMPT,
			input: [
				{
					role: "user",
					content: [
						{ type: "input_text", text: "Extract this receipt." },
						fileContent,
					],
				},
			],
			// No `temperature`: the reasoning-era models reject any value but the
			// default with a 400 rather than ignoring it.
			reasoning: { effort: EXTRACTION_REASONING_EFFORT },
			text: {
				format: zodTextFormat(openaiReceiptSchema, "receipt"),
				verbosity: EXTRACTION_VERBOSITY,
			},
		}),
	);

	const message = response.output.find((item) => item.type === "message");
	const refusal = message?.content.find((part) => part.type === "refusal");
	if (refusal) {
		throw new Error(
			`OpenAI declined to read "${filename}": ${refusal.refusal}`,
		);
	}

	const parsed = response.output_parsed;
	if (parsed === null || parsed === undefined) {
		// A run that hit the token cap reports why; anything else is a genuine
		// empty answer.
		const reason = response.incomplete_details?.reason;
		throw new Error(
			reason
				? `OpenAI could not finish reading "${filename}" (${reason}). Please try again.`
				: `OpenAI returned no content for file "${filename}". Please try again.`,
		);
	}

	// Re-validates against the canonical schema, which is what the bench
	// scored — a wire-schema-shaped answer that the canonical schema rejects
	// is a failed extraction here too.
	const receipt = await withReadableSchemaError(filename, async () =>
		mapOpenAiReceipt(parsed),
	);

	if (receipt.currency !== APP_CURRENCY) {
		// The dashboard sums every receipt as euros (`app/lib/format.ts`), so a
		// receipt in another currency would be silently added to a total it does
		// not belong in. The shared contract accepts any ISO code because the
		// bench scores that field; the app is the one that cannot spend it.
		throw new Error(
			`"${filename}" is priced in ${receipt.currency}. Only ${APP_CURRENCY} receipts can be added.`,
		);
	}

	// Restores — and widens — the items-versus-total check the previous
	// extractor did by hand. These are the same four oracles the bench scores
	// with, over the receipt's own printed numbers.
	const check = reconcileReceipt(toReconciliationReceipt(receipt));
	if (!check.ok) {
		console.warn(
			`"${filename}" does not reconcile:`,
			check.failures.map((f) => `${f.oracle}: ${f.message}`).join("; "),
		);
	}

	return { receipt, reconciliation: check };
}

async function classifyReceipt(
	client: OpenAI,
	storeName: string,
	rawNames: string[],
): Promise<ReceiptClassification> {
	const response = await withReadableSchemaError("item classification", () =>
		client.responses.parse({
			model: CLASSIFICATION_MODEL,
			input: [
				{
					role: "user",
					content: buildClassificationPrompt(storeName, rawNames),
				},
			],
			text: { format: zodTextFormat(ClassificationSchema, "classification") },
		}),
	);

	const parsed = response.output_parsed;
	if (parsed === null || parsed === undefined) {
		throw new Error(
			"OpenAI returned no content for item classification. Please try again.",
		);
	}

	return {
		receiptKind: parsed.receiptKind,
		pantryRelevant: parsed.pantryRelevant,
		isPurchase: parsed.isPurchase,
		items: validateClassification(parsed.items, rawNames.length),
	};
}

/**
 * Extracts structured receipt data from one or more PDF/JPEG/PNG buffers
 * using OpenAI. Two passes per file: Pass 1 reads the file for what's
 * literally printed (store, items, prices, date, total); Pass 2 classifies
 * each item's raw name into the taxonomy over text only — and judges what kind
 * of receipt it is and whether it belongs in the grocery insights — so all of
 * that can later be improved and re-run without re-reading any file. Processes files
 * sequentially.
 * @param files - Array of { filename, data, mimeType } for each file. HEIC
 *   is not accepted here — callers convert it to JPEG first, since OpenAI's
 *   vision API doesn't read HEIC.
 * @param _userId - Reserved for future use (e.g. logging); not used by OpenAI
 * @returns Array of validated extraction results, one per file
 */
export async function extractReceiptFromFile(
	files: { filename: string; data: Buffer; mimeType: string }[],
	_userId: string,
): Promise<ExtractedReceipt[]> {
	const client = getOpenAIClient();
	const results: ExtractedReceipt[] = [];

	for (const { filename, data, mimeType } of files) {
		const { receipt: extraction, reconciliation } = await extractOneReceipt(
			client,
			filename,
			data,
			mimeType,
		);
		const classification = await classifyReceipt(
			client,
			extraction.store.name,
			extraction.items.map((item) => item.rawName),
		);

		// A coupon or information slip forced through Pass 1's `.min(1)` items
		// array, corroborated by nothing having been paid. Refused here the same
		// way a non-EUR receipt is a few lines up in `extractOneReceipt` — the
		// throw becomes a "replace the file" failure in `ingestReceiptFile`.
		// An `isPurchase: false` that *did* have a total paid is left to reach
		// review, where the cue is dismissible.
		if (
			shouldRefuseAsNonPurchase({
				isPurchase: classification.isPurchase,
				totalPaidCents: extraction.totalPaidCents,
			})
		) {
			throw new Error(NON_RECEIPT_MESSAGE);
		}

		const items: ExtractedReceiptItem[] = extraction.items.map((item, i) => ({
			...item,
			...classification.items[i],
		}));

		results.push({
			store: {
				name: extraction.store.name,
				address: extraction.store.address,
			},
			receipt: {
				transactionDate: extraction.transactionDate,
				totalPaidCents: extraction.totalPaidCents,
				currency: extraction.currency,
				// Pass 1's own `receiptKind` / `pantryRelevant` are deliberately
				// not read here. They are required by the shared extraction
				// contract and the bench scores them, but the extraction prompt
				// never mentions them and its first rule forbids inferring
				// anything — so what comes back is whatever phrase the paper
				// happened to print. Pass 2 is asked the question properly.
				receiptKind: classification.receiptKind,
				pantryRelevant: classification.pantryRelevant,
				isPurchase: classification.isPurchase,
				basketDiscountCents: extraction.basketDiscountCents,
				items,
				reconciliation,
			},
		});
	}

	return results;
}
