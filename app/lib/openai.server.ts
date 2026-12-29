import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type {
	ResponseInputContent,
	ResponseInputImage,
} from "openai/resources/responses/responses";
import type { Reasoning } from "openai/resources/shared";
import { z } from "zod";
import { describeError } from "./describe-error";
import { requireOpenAIEnv } from "./env.server";
import {
	mapOpenAiReceipt,
	openaiReceiptSchema,
} from "./extraction-openai-schema";
import {
	EXTRACTION_PROMPT,
	EXTRACTION_PROMPT_HASH,
	extractionRequest,
	hashPrompt,
} from "./extraction-prompt.server";
import {
	type CanonicalLine,
	type CanonicalReceipt,
	toReconciliationReceipt,
} from "./extraction-schema";
import { splitDepositLines } from "./receipt-deposits";
import {
	NonPurchaseError,
	shouldRefuseAsNonPurchase,
} from "./receipt-purchase-check";
import { settleReceipt } from "./receipt-settlement";
import {
	CATEGORY_IDS,
	type CategoryId,
	canonicalizeSubcategory,
	getSubcategoriesForCategory,
	isNotFood,
	NOT_FOOD_SUBCATEGORY,
	SUBCATEGORY_NAMES,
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
 * it, so raising either number means raising the platform limit first. The
 * second read (`readAgain`) is not in that sum: it only follows a quick first
 * one, and has a limit of its own. Nor is the call to
 * `CLASSIFICATION_FALLBACK`: it follows an error OpenAI sent back, and those
 * normally come quickly.
 */
const OPENAI_TIMEOUT_MS = 90_000;
const OPENAI_MAX_RETRIES = 1;

/**
 * When a receipt that doesn't add up is read a second time, and for how long.
 *
 * Both reads and the classification share the 120s `ingestReceiptFile` gives
 * a file, and running out of it fails the file and deletes the upload — so a
 * second read that ran long would lose a receipt the first had already read.
 * These two leave the classification at least 25s. That should be plenty, but
 * it is not a guarantee: its own limit is `OPENAI_TIMEOUT_MS`.
 *
 * Of 48 stored bench reads of this model and effort, about 40 took under 50s
 * and the slowest 77s.
 */
const SECOND_READ_MAX_FIRST_MS = 50_000;
const SECOND_READ_TIMEOUT_MS = 45_000;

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
			throw new Error("Couldn't read this receipt. Try again.");
		}
		throw error;
	}
}

/* ---------- Pass 1: extraction (only what's printed on the receipt) ---------- */

/**
 * Pass 1 is not defined here. Its prompt (the live version under
 * `app/lib/prompts/`, picked in `extraction-prompt-version.ts`), its wire
 * schema (`extraction-openai-schema.ts`) and the canonical contract behind it
 * (`extraction-schema.ts`) are the same modules the bench runs, so "what the
 * bench measured" and "what the app sends" cannot drift apart. The only thing
 * left here is the call.
 */

/* ---------- Pass 2: classification (cheap, text-only, over stored strings) ---------- */

const ClassifiedItemSchema = z
	.object({
		category: z.enum(CATEGORY_IDS),
		/**
		 * One of the fixed names, or `""` when the product name carries no
		 * usable signal. The list is closed, so the model cannot invent one;
		 * the pairing with `category` is checked in `validateClassification`,
		 * since an enum cannot express it.
		 */
		subcategory: z.enum(["", ...SUBCATEGORY_NAMES]),
		productType: z.string().min(1),
		/**
		 * Whether this line is food or drink. This app tracks food only, so a
		 * sweater or a bottle of detergent on a grocery receipt is marked
		 * `false` here — the review screen then flags it for removal
		 * (`non-food-cue.tsx`). A line the user keeps anyway stays in the
		 * receipt total but out of every food insight; it is never dropped.
		 */
		pantryRelevant: z.boolean(),
	})
	.strict();

/**
 * Pass 2's whole answer: whether this is a purchase at all, plus one
 * classification row per line. It rides alongside the per-item work rather than
 * in a call of its own — Pass 2 is already reading every product name with the
 * store name, which is the whole evidence the `isPurchase` judgement has — so
 * it costs no extra call and no extra latency.
 */
const ClassificationSchema = z
	.object({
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

/**
 * One classified item as the rest of the app sees it. `subcategory` is widened
 * back to `string`: a draft under review holds whatever the reviewer has
 * picked so far (`""` included), and it is re-resolved against the list at
 * the write boundary rather than trusted as typed.
 */
type ClassifiedItem = Omit<
	z.infer<typeof ClassifiedItemSchema>,
	"subcategory"
> & { subcategory: string };

/** Pass 2's whole answer: the purchase verdict plus one row per line. */
export type ReceiptClassification = {
	isPurchase: boolean;
	items: ClassifiedItem[];
};

/**
 * The list is given in full. It is closed — the structured output only admits
 * these names — so showing all of them is what lets the model pick the right
 * one rather than the nearest one it was shown.
 *
 * Every rule cites its target as `CATEGORY / "Name"`, quoted exactly as the
 * vocabulary renders it — names contain commas and slashes, so an unquoted one
 * has no visible end. Exported for `openai.server.test.ts`, which reads each
 * citation back and fails if one names a pair the vocabulary no longer holds.
 * Nothing measures the rules themselves: Pass 2 has no bench.
 */
export function buildClassificationPrompt(
	storeName: string,
	rawNames: string[],
): string {
	const categoryList = CATEGORY_IDS.join(", ");
	const vocabulary = CATEGORY_IDS.map(
		(id) =>
			`- ${id}: ${getSubcategoriesForCategory(id as CategoryId)
				.map((name) => `"${name}"`)
				.join(", ")}`,
	).join("\n");

	const numberedItems = rawNames
		.map((name, i) => `${i + 1}. ${name}`)
		.join("\n");

	// copy-lexicon-ignore: model-facing prompt, not UI copy
	return `You are a grocery receipt classification assistant. This app tracks food and drink only. Classify the receipt below, and each of its product names, into the store taxonomy. Return a single JSON object with this exact structure (no markdown, no code fence):

{
  "isPurchase": <true or false — is this a purchase receipt at all>,
  "items": [
    {
      "category": "<one of: ${categoryList}>",
      "subcategory": "<a subcategory name from the list for that category, or "" if the name gives no signal>",
      "productType": "<short human-readable product type>",
      "pantryRelevant": <true or false — is this line food or drink>
    }
  ]
}

Subcategories, by category:
${vocabulary}

Rules:
- Return exactly ${rawNames.length} objects in "items", one per product below, in the same order.
- category must be exactly one of: ${categoryList}.
- Classify what the product physically is, not what one word inside its name sounds like. Receipt names are abbreviated and often not in English; a single token is often a variety, brand, flavour, shape or scent rather than the product itself. Read the whole name together with the store before you choose.
  - "T. CHERRY", "CHERRY NEGRO" and the like are a variety of tomato — PRODUCE / "Fresh Vegetables", not BEVERAGES / "Juice".
  - Names such as "cream crackers" (SNACKS / "Crackers & Crispbreads"), "cream soda" (BEVERAGES / "Soft Drinks") and "peanut butter" (PANTRY / "Spreads & Jams") are named after a taste or texture; file them by what they are, not by the word.
  - "Tortilla chips" are SNACKS / "Crisps & Popcorn", not BAKERY / "Wraps & Flatbreads".
  - "Coconut milk" depends on the pack: a carton sold as a drink is DAIRY / "Plant-Based Dairy"; a tin for cooking is PANTRY / "Cans & Jars".
  - A fruit or flavour word on a snack, yogurt, drink or dessert names the flavour, not the aisle: "strawberry yogurt" is DAIRY / "Yogurt", "lemon biscuits" are BAKERY / "Cookies & Biscuits".
- Most receipt names are terse and abbreviated — that alone is not a reason to give up. Use the store and the whole name to make your best single guess even when you are not fully certain. Only when a name carries no usable signal at all (a bare code, a lone ambiguous token) leave subcategory as an empty string "" — a person will choose it.
- subcategory must be exactly one of the names listed above for the category you chose. The list is closed: never write a name that is not on it, and never use a name listed under a different category.
- Every line with "pantryRelevant": false (not food or drink, defined below) is OTHER / "Not Food" — no other pair, and it overrides every rule that follows, which are all about food. OTHER / "Other Food" is for food or drink that has no home anywhere in the list (ice cubes, for example).
- Disambiguation rules for the overlaps. Where a rule names a category and subcategory, use exactly that pair.
  State of matter comes first: frozen beats chilled, chilled beats shelf-stable.
  1. Anything frozen goes under FROZEN, whatever it is:
     - peas, berries, frozen herbs → FROZEN / "Frozen Fruit & Vegetables"
     - cod, prawns, chicken, frozen plant-based burgers → FROZEN / "Frozen Meat & Fish"
     - lasagne, pizza, frozen bread, part-baked rolls sold frozen, puff pastry → FROZEN / "Frozen Meals & Pizza"
     - pancakes, waffles, frozen croissants → FROZEN / "Frozen Breakfast"
     - ice cream, sorbet, frozen cakes → FROZEN / "Ice Cream & Frozen Desserts"
  2. A meal is filed by how it is stored:
     - chilled ready meal, sandwich, wrap, chilled pizza, sushi → DELI / "Ready Meals"
     - frozen → FROZEN / "Frozen Meals & Pizza"
     - shelf-stable (instant noodle cup, boxed mac & cheese, meal kit, microwave pouch) → PANTRY / "Instant Meals"
  3. Desserts and doughs:
     - chilled pot desserts (mousse, custard, panna cotta, chilled cheesecake) and chilled dough (cookie dough, pastry sheets, pizza base) → DAIRY / "Chilled Desserts & Dough"
     - baked cakes, pies and pastries → BAKERY / "Cakes & Pastries"
     - frozen → rule 1
  Meat, fish and deli:
  4. Canned or jarred fish or seafood (tuna, sardines, anchovies, mussels in a tin) → MEAT_SEAFOOD / "Canned Fish & Seafood". Soup → PANTRY / "Soups & Stock". Every other canned or jarred item (tomatoes, fruit, sweetcorn, canned meat) → PANTRY / "Cans & Jars".
  5. Raw versus processed:
     - raw beef, pork, veal or lamb cuts, mince, raw burgers → MEAT_SEAFOOD / "Fresh Beef, Pork & Lamb"
     - raw chicken, turkey, duck → MEAT_SEAFOOD / "Fresh Poultry"
     - fresh or cooked-chilled fish and shellfish → MEAT_SEAFOOD / "Fresh Fish & Seafood"
     - bacon, sausages, lardons, whole cured pieces (a whole chorizo, a jamón), smoked salmon, surimi, dried salted cod (bacalhau) — sliced or not, since rule 6 covers meat only → MEAT_SEAFOOD / "Cured & Smoked Meat"
  6. Sliced cold cuts:
     - ready-to-eat sliced meat (sliced ham, turkey breast, salami, mortadella, sliced chorizo) → DELI / "Sliced Meats & Cheeses"
     - cheese of any kind, sliced or not → DAIRY / "Cheese"; only an assorted meat-and-cheese platter → DELI / "Sliced Meats & Cheeses"
  7. Hot and cooked: rotisserie chicken, hot-counter and roast items → DELI / "Hot Food". Raw chicken is never DELI.
  8. Plant protein: tofu, tempeh, seitan, vegan mince, sausages and burgers → MEAT_SEAFOOD / "Plant-Based Meat". Plant milk, yogurt and cheese → DAIRY / "Plant-Based Dairy".
  Produce versus deli:
  9. Cut versus composed: raw produce that is only washed, cut or mixed (fruit pots, stir-fry mix, spiralised courgette) → PRODUCE / "Cut Fruit & Vegetables". Once it is cooked, dressed or combined with non-produce ingredients it is DELI: a side or salad → DELI / "Salads & Sides", a meal → rule 2.
  10. Salads:
     - bagged leaves, spinach, rocket, salad kits of raw leaves → PRODUCE / "Salad Leaves"
     - dressed or composed salads (potato, pasta, coleslaw, tabbouleh), hummus and chilled dips, olives from the counter → DELI / "Salads & Sides"
     - jarred olives → PANTRY / "Cans & Jars"
  11. Herbs: fresh → PRODUCE / "Fresh Herbs"; dried → PANTRY / "Spices & Herbs"; frozen → rule 1.
  Beverages:
  12. Alcohol: beer, wine, cider, spirits, pre-mixed alcoholic cans, cooking wine and cooking sherry → BEVERAGES / "Alcohol". Alcohol-free beer and wine → BEVERAGES / "Soft Drinks". Wine vinegar → PANTRY / "Sauces, Oils & Vinegar".
  13. Mixers and waters:
     - tonic, soda water, cola, lemonade, diluting squash and cordials, sweetened iced tea → BEVERAGES / "Soft Drinks". Squash sold as a vegetable (butternut, acorn) is PRODUCE / "Fresh Vegetables".
     - still, sparkling or flavoured water, coconut water → BEVERAGES / "Water"
     - isotonic and energy drinks → BEVERAGES / "Energy & Sports Drinks"
  14. Juice: 100% juice, nectars, smoothies → BEVERAGES / "Juice". Diluting squash → rule 13. Pancake or maple syrup → PANTRY / "Spreads & Jams".
  15. Hot drinks: coffee (beans, ground, capsules, ready-to-drink coffee), tea, herbal infusions, hot-chocolate powder → BEVERAGES / "Coffee & Tea". Baking cocoa → PANTRY / "Baking Supplies".
  16. Milk-based drinks: flavoured milk → DAIRY / "Milk & Cream"; kefir and drinking yogurt → DAIRY / "Yogurt"; ready-to-drink protein shakes → NUTRITION / "Meal Replacements & Shakes".
  Nutrition versus snacks versus baby:
  17. Bars:
     - bars sold on a protein or sports claim (protein bar, energy bar) and energy gels → NUTRITION / "Energy & Protein Bars"
     - cereal, granola and muesli bars, flapjacks → SNACKS / "Snack & Granola Bars"
     - confectionery bars (Mars, Snickers) → SNACKS / "Chocolate & Sweets"
  18. Protein-branded everyday food stays in its own aisle: high-protein yogurt or skyr → DAIRY / "Yogurt"; protein bread → BAKERY / "Bread & Rolls". Protein powders → NUTRITION / "Protein Powders". Vitamins, fish oil, fibre and other supplements → NUTRITION / "Vitamins & Supplements". Energy drinks stay BEVERAGES / "Energy & Sports Drinks", not NUTRITION.
  19. Baby, only when the name says baby, infant or toddler (an unlabelled adult equivalent files normally):
     - baby or toddler cereals, rusks and puffs → BABY / "Baby Cereals & Snacks"
     - formula at any stage, including growing-up milk → BABY / "Baby Formula", never DAIRY
     - baby jars and pouches → BABY / "Baby Food"
  Bakery versus snacks versus pantry:
  20. Biscuits and crackers: sweet biscuits and cookies, packaged or not (digestives, Maria, Oreo, chocolate biscuits) → BAKERY / "Cookies & Biscuits". Savoury crackers, crispbreads, rice cakes, breadsticks, tostas → SNACKS / "Crackers & Crispbreads".
  21. Bread: loaves, rolls, baguettes, part-baked rolls kept at room temperature → BAKERY / "Bread & Rolls"; tortillas, wraps, pitta, naan → BAKERY / "Wraps & Flatbreads"; breadcrumbs → PANTRY / "Baking Supplies".
  22. Breakfast: cereal, oats, loose granola, muesli → PANTRY / "Cereal & Oats". Fresh croissants → BAKERY / "Cakes & Pastries". Pancake mix → PANTRY / "Baking Supplies".
  23. Nuts, seeds and dried fruit, whether plain, for baking or for snacking, including chia and flax → SNACKS / "Nuts & Dried Fruit". Nut butters and chocolate spread → PANTRY / "Spreads & Jams".
  24. Chocolate and popcorn: chocolate bars and sweets → SNACKS / "Chocolate & Sweets"; baking chocolate and cocoa → PANTRY / "Baking Supplies"; popcorn, including microwave kernels → SNACKS / "Crisps & Popcorn".
  Inside PANTRY:
  25. PANTRY / "World Foods" is a last resort. File by function first: soy sauce and curry paste → PANTRY / "Sauces, Oils & Vinegar"; rice noodles → PANTRY / "Rice, Pasta & Noodles"; coconut milk → the coconut-milk example above. Use it only for cuisine-specific items with no functional home, such as nori sheets or mochi.
  26. Pantry pairs:
     - dried beans, lentils, chickpeas → PANTRY / "Cans & Jars"
     - rice, quinoa, couscous, dried and fresh pasta → PANTRY / "Rice, Pasta & Noodles"
     - stock cubes, broth, soups → PANTRY / "Soups & Stock"
     - salt, pepper, spices, dried herbs → PANTRY / "Spices & Herbs"
     - oil, vinegar, passata, pasta sauce → PANTRY / "Sauces, Oils & Vinegar"
     - sugar, sweeteners, yeast, gelatine → PANTRY / "Baking Supplies"
  27. Inside DAIRY: cooking cream and whipped cream → DAIRY / "Milk & Cream"; sour cream, crème fraîche, quark, buttermilk → DAIRY / "Yogurt"; margarine and plant spreads → DAIRY / "Butter & Margarine".
- productType is a short human-readable type (e.g. "Whole Milk", "White Bread").
- "isPurchase" is true when the receipt records goods or services actually bought — line items with an amount paid. It is false for a coupon, discount voucher, loyalty or points statement, gift-card balance, address-update slip or marketing insert, even when it is printed on receipt paper with a store name and header and the products below read like real items.
- An item's "pantryRelevant" is true when the product itself is food or drink a household consumes. It is false for cleaning products, toiletries and personal care, homeware, clothing, electronics, toys, stationery, tobacco, pet food, lottery tickets, gift cards, bags, deposits, and any non-purchase line — this app tracks food only, so review uses this flag to offer those lines for removal. Alcohol is a drink, so it is true. Judge every line on its own: a grocery receipt routinely carries a non-food item.
- Return only the JSON object, no other text.

Store: ${storeName}

Products (${rawNames.length} total):
${numberedItems}`;
}

/**
 * The classification prompt's fingerprint. Unlike Pass 1's, the prompt is
 * built per receipt — the store and the product names are in it — so what is
 * hashed is the prompt built around fixed placeholders: every byte of the
 * rules and the list, and none of any one receipt. Any edit to either gives a
 * new hash.
 */
const CLASSIFICATION_PROMPT_HASH = hashPrompt(
	buildClassificationPrompt("{store}", ["{product}"]),
);

/**
 * The things the structured-output schema cannot guarantee on its own: that
 * there is exactly one classification per product sent (it depends on the
 * input, not the shape), that the subcategory belongs to the category it came
 * with (the enum only knows the flat list of names), and that "not food" is
 * said the same way twice.
 *
 * A subcategory from another category's list is dropped to `""` rather than
 * trusted or rejected: the item reaches review with no subcategory, and Save
 * waits for the reviewer to choose one. A non-food item is filed
 * `OTHER / Not Food` whatever pair came with it — the prompt asks for exactly
 * that, and `isNotFood` is what the rest of the app reads the flag from.
 *
 * Exported for `openai.server.test.ts`.
 */
export function validateClassification(
	items: ClassifiedItem[],
	expectedCount: number,
): ClassifiedItem[] {
	if (items.length !== expectedCount) {
		throw new Error(
			`Receipt classification returned ${items.length} items, expected ${expectedCount}.`,
		);
	}
	return items.map((item) => {
		if (!item.pantryRelevant || isNotFood(item)) {
			return {
				...item,
				category: "OTHER",
				subcategory: NOT_FOOD_SUBCATEGORY,
				pantryRelevant: false,
			};
		}
		return {
			...item,
			subcategory:
				canonicalizeSubcategory(item.category, item.subcategory) ?? "",
		};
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
 * A size someone typed, or cleared (`""`), and where it was. Without
 * `lastTime` it is this saved item's own. With it, it comes from an earlier
 * purchase, and holds only for that product (its `normalizeProductName` key)
 * at that chain (`chainKeyOf`): `otherStore` is set while the review names a
 * different one.
 */
export type KnownPackSize = {
	size: string;
	lastTime?: { productKey: string; chainKey: string; otherStore?: true };
};

/**
 * One reviewable line: everything the receipt printed, plus where Pass 2 filed
 * it. The money on it is still the receipt's own decomposition —
 * `grossPriceCents - discountCents === totalPriceCents` — and is reduced to
 * the two net columns `receipt_items` stores in `receipts.server.ts`, at the
 * moment of writing and nowhere earlier.
 */
export type ExtractedReceiptItem = CanonicalLine &
	ClassifiedItem & {
		/**
		 * The pack size a person typed on review or edit, blank when they cleared
		 * one. Never the model's: absent means the size is read off `rawName`. See
		 * `pack-size.ts`.
		 */
		packSize?: string;
		/** The size already on record that the Size field starts out from. */
		knownPackSize?: KnownPackSize;
	};

export type ExtractedReceipt = {
	store: ExtractedStore;
	receipt: {
		transactionDate: string;
		totalPaidCents: number;
		currency: string;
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
		 * The receipt's deposit lines, folded into one signed amount — see
		 * `receipt-deposits.ts`. They are not in `items`. Optional: a pending row
		 * written before deposits were kept apart has none, and may still carry
		 * its deposit lines among the items, which `createReceiptDraft` splits
		 * off the same way.
		 */
		depositCents?: number;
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
 * How one receipt was read: the models and prompts behind each pass, and each
 * pass's own answer. Stored on the pending row and, once the receipt is saved,
 * as its `receipt_extractions` row — see that table in `db/schema.ts`.
 *
 * The outputs are the models' answers as parsed from their structured output,
 * before this app does anything to them: Pass 1's in the wire schema (not yet
 * mapped to the canonical one), Pass 2's before `validateClassification`
 * re-files or blanks anything. A saved receipt can differ from it through the
 * app's own checks (`settleReceipt`) as well as through the user's edits.
 */
export type ExtractionRecord = {
	extractionModel: string;
	extractionReasoningEffort: string;
	extractionPromptHash: string;
	classificationModel: string;
	classificationPromptHash: string;
	extractionOutput: unknown;
	classificationOutput: unknown;
};

/** One file's extraction, and the record of how it was made. */
export type ExtractionResult = {
	extracted: ExtractedReceipt;
	record: ExtractionRecord;
};

/**
 * Multimodal: reads the file itself. `openai-vision:gpt-5.4-mini-2026-03-17` at
 * `medium` effort / `low` verbosity is the accuracy pick of
 * `bench/results/dev-shortlist.md`: 97.7% `lineF1` (mean of 3) against
 * `gpt-4o`'s 71.0%, at $0.0250 a receipt instead of $0.0101.
 *
 * They were measured with prompt v1. The live prompt is v3
 * (`extraction-prompt-version.ts`), which has no bench run yet.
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
 * Classifies when OpenAI answers `CLASSIFICATION_MODEL` with an error, which
 * from 14 January 2027 is every time: that is the day it shuts that model down
 * (https://developers.openai.com/api/docs/deprecations). Without this, every
 * scan would fail from then on, its upload deleted.
 *
 * The model that has just read the receipt, so there is no new one to depend
 * on. It costs more than the one it stands in for, and neither how well nor
 * how fast it classifies has been measured.
 *
 * `low` because the answer may have to come quickly — see
 * `SECOND_READ_TIMEOUT_MS`.
 */
const CLASSIFICATION_FALLBACK = {
	model: EXTRACTION_MODEL,
	reasoning: { effort: "low" },
} as const;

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

/** One read of a receipt: settled, checked, and the model's own answer. */
type ReceiptRead = {
	receipt: CanonicalReceipt;
	reconciliation: ReconciliationResult;
	output: unknown;
};

/** Whether the items come to the total paid, whatever the other checks say. */
function addsUp(read: ReceiptRead): boolean {
	return !read.reconciliation.failures.some(
		(failure) => failure.oracle === "total",
	);
}

async function extractOneReceipt(
	client: OpenAI,
	filename: string,
	data: Buffer,
	mimeType: string,
): Promise<ReceiptRead> {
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

	const startedAt = Date.now();
	const first = await readReceipt(client, filename, fileContent);
	const read =
		(await readAgain(
			client,
			filename,
			fileContent,
			first,
			Date.now() - startedAt,
		)) ?? first;

	if (!read.reconciliation.ok) {
		console.warn(
			`"${filename}" does not reconcile:`,
			read.reconciliation.failures
				.map((f) => `${f.oracle}: ${f.message}`)
				.join("; "),
		);
	}
	return read;
}

/**
 * Reads the receipt once more when the first read doesn't add up, and returns
 * that read only if it does. `undefined` means keep the first.
 *
 * What the model misses, it misses at random. Scanned five times, one Lidl
 * receipt lost the same two discount lines once and came back right four
 * times. In the bench's stored runs of this model family, 10 of 12 second
 * reads of a receipt that hadn't added up did, and all 10 had every amount
 * right.
 *
 * It is the same request over again, with no mention of the first answer:
 * shown its own JSON, `gpt-4o` handed it back unchanged every time
 * (`bench/results/repair-strategies.md`; not measured on this model). The
 * total may differ between the two reads, since a misread total is one of the
 * things this puts right.
 *
 * An error or a timeout here keeps the first read. What it does use up is time
 * the classification shares — see `SECOND_READ_TIMEOUT_MS`.
 */
async function readAgain(
	client: OpenAI,
	filename: string,
	fileContent: ResponseInputContent,
	first: ReceiptRead,
	firstMs: number,
): Promise<ReceiptRead | undefined> {
	if (addsUp(first)) return undefined;
	// Nothing paid is what a coupon looks like, and is what gets it refused
	// (`receipt-purchase-check.ts`). A second try at one could only make up a
	// total that fits its made-up items, and get it past that check.
	if (first.receipt.totalPaidCents <= 0) return undefined;

	const seconds = (ms: number) => `${Math.round(ms / 1000)}s`;
	if (firstMs > SECOND_READ_MAX_FIRST_MS) {
		console.warn(
			`Second read of "${filename}" skipped: the first took ${seconds(firstMs)}`,
		);
		return undefined;
	}

	const startedAt = Date.now();
	try {
		const second = await readReceipt(client, filename, fileContent, {
			// A signal, not the SDK's `timeout`: that one stops counting when the
			// response starts, and an answer can still stall after it.
			signal: AbortSignal.timeout(SECOND_READ_TIMEOUT_MS),
			maxRetries: 0,
		});
		const kept = addsUp(second);
		console.warn(
			`Second read of "${filename}" ${kept ? "adds up, kept" : "doesn't add up either, first kept"} (${seconds(Date.now() - startedAt)})`,
		);
		return kept ? second : undefined;
	} catch (error) {
		console.warn(
			`Second read of "${filename}" failed after ${seconds(Date.now() - startedAt)}, first kept: ${describeError(error)}`,
		);
		return undefined;
	}
}

async function readReceipt(
	client: OpenAI,
	filename: string,
	fileContent: ResponseInputContent,
	options?: { signal: AbortSignal; maxRetries: number },
): Promise<ReceiptRead> {
	const response = await withReadableSchemaError(filename, () =>
		client.responses.parse(
			{
				model: EXTRACTION_MODEL,
				instructions: EXTRACTION_PROMPT,
				input: [
					{
						role: "user",
						content: [
							{ type: "input_text", text: extractionRequest() },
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
			},
			options,
		),
	);

	const message = response.output.find((item) => item.type === "message");
	const refusal = message?.content.find((part) => part.type === "refusal");
	if (refusal) {
		console.error(`Model refused to read "${filename}": ${refusal.refusal}`);
		throw new Error(
			"Couldn't read this receipt. Try again, or try a clearer photo.",
		);
	}

	const parsed = response.output_parsed;
	if (parsed === null || parsed === undefined) {
		// A run that hit the token cap reports why; anything else is a genuine
		// empty answer. Either way the user gets the same plain message — the
		// reason is only useful in the logs.
		const reason = response.incomplete_details?.reason;
		console.error(
			reason
				? `Extraction incomplete for "${filename}" (${reason})`
				: `Extraction returned no content for "${filename}"`,
		);
		throw new Error("Couldn't read this receipt. Try again.");
	}

	// Re-validates against the canonical schema, which is what the bench
	// scored — a wire-schema-shaped answer that the canonical schema rejects
	// is a failed extraction here too.
	const read = await withReadableSchemaError(filename, async () =>
		mapOpenAiReceipt(parsed),
	);

	// Everything below works on the settled receipt; `output` keeps the
	// model's own answer, which is what `receipt_extractions` records.
	const receipt = settleReceipt(read);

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
	const reconciliation = reconcileReceipt(toReconciliationReceipt(receipt));

	return { receipt, reconciliation, output: parsed };
}

/**
 * Any error OpenAI answers with moves on to the fallback, not only "no such
 * model": there is no knowing ahead which one a retired model gives. An
 * overloaded or rate-limited model gets there too, but only after the SDK's
 * own retry, which waits as long as OpenAI asks — so that can be too late.
 *
 * No answer at all — a timeout, a lost connection — still fails. It says
 * nothing about the model, and the SDK has already asked twice.
 */
async function classifyReceipt(
	client: OpenAI,
	storeName: string,
	rawNames: string[],
): Promise<{
	classification: ReceiptClassification;
	output: unknown;
	model: string;
}> {
	const prompt = buildClassificationPrompt(storeName, rawNames);
	const ask = async (using: { model: string; reasoning?: Reasoning }) => {
		const response = await withReadableSchemaError("item classification", () =>
			client.responses.parse({
				...using,
				input: [{ role: "user", content: prompt }],
				text: { format: zodTextFormat(ClassificationSchema, "classification") },
			}),
		);
		return { model: using.model, parsed: response.output_parsed };
	};

	const { model, parsed } = await ask({ model: CLASSIFICATION_MODEL }).catch(
		(error: unknown) => {
			// The SDK gives an error a status only when OpenAI sent one.
			if (!(error instanceof OpenAI.APIError) || error.status === undefined) {
				throw error;
			}
			console.warn(
				`Classifying with ${CLASSIFICATION_FALLBACK.model} instead: ${describeError(error)}`,
			);
			return ask(CLASSIFICATION_FALLBACK);
		},
	);

	if (parsed === null || parsed === undefined) {
		console.error("Classification returned no content");
		throw new Error("Couldn't read this receipt. Try again.");
	}

	return {
		classification: {
			isPurchase: parsed.isPurchase,
			items: validateClassification(parsed.items, rawNames.length),
		},
		output: parsed,
		model,
	};
}

/**
 * Takes a receipt's deposit lines out of its items, into one signed amount
 * (`receipt-deposits.ts`). A slip with nothing but deposit lines — a return
 * machine's voucher — has no purchase to review, and is refused like any
 * other voucher.
 */
export function separateDeposits(items: CanonicalLine[]): {
	lines: CanonicalLine[];
	depositCents: number;
} {
	const { items: lines, depositCents } = splitDepositLines(items);
	if (lines.length === 0) throw new NonPurchaseError();
	return { lines, depositCents };
}

/**
 * Extracts structured receipt data from one or more PDF/JPEG/PNG buffers
 * using OpenAI. Two passes per file: Pass 1 reads the file for what's
 * literally printed (store, items, prices, date, total), a second time if the
 * items don't come to the total; Pass 2 classifies
 * each item's raw name into the taxonomy over text only — flagging any line
 * that is not food — and judges whether the slip is a purchase at all, so all
 * of that can later be improved and re-run without re-reading any file.
 * Processes files sequentially.
 * @param files - Array of { filename, data, mimeType } for each file. HEIC
 *   is not accepted here — callers convert it to JPEG first, since OpenAI's
 *   vision API doesn't read HEIC.
 * @param _userId - Reserved for future use (e.g. logging); not used by OpenAI
 * @returns Array of validated extraction results, one per file, each with
 *   the record of how it was made
 */
export async function extractReceiptFromFile(
	files: { filename: string; data: Buffer; mimeType: string }[],
	_userId: string,
): Promise<ExtractionResult[]> {
	const client = getOpenAIClient();
	const results: ExtractionResult[] = [];

	for (const { filename, data, mimeType } of files) {
		const {
			receipt: extraction,
			reconciliation,
			output: extractionOutput,
		} = await extractOneReceipt(client, filename, data, mimeType);

		// Before Pass 2, so deposit lines are never classified. The
		// reconciliation above already ran over every printed line, deposits
		// included, which is what the paper adds up.
		const { lines, depositCents } = separateDeposits(extraction.items);

		const {
			classification,
			output: classificationOutput,
			model: classificationModel,
		} = await classifyReceipt(
			client,
			extraction.store.name,
			lines.map((item) => item.rawName),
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
			throw new NonPurchaseError();
		}

		const items: ExtractedReceiptItem[] = lines.map((item, i) => ({
			...item,
			...classification.items[i],
		}));

		const extracted: ExtractedReceipt = {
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
				// happened to print. The app does not use them: this is a
				// food-only tracker, and non-food is handled per line.
				isPurchase: classification.isPurchase,
				basketDiscountCents: extraction.basketDiscountCents,
				...(depositCents !== 0 && { depositCents }),
				items,
				reconciliation,
			},
		};

		results.push({
			extracted,
			record: {
				extractionModel: EXTRACTION_MODEL,
				extractionReasoningEffort: EXTRACTION_REASONING_EFFORT,
				extractionPromptHash: EXTRACTION_PROMPT_HASH,
				classificationModel,
				classificationPromptHash: CLASSIFICATION_PROMPT_HASH,
				extractionOutput,
				classificationOutput,
			},
		});
	}

	return results;
}
