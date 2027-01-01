import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type {
	ResponseInputContent,
	ResponseInputImage,
	ResponseUsage,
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
import {
	LISTED_PRODUCTS,
	type ListedProduct,
	listedNamesIn,
	listedProductNamed,
} from "./product-list";
import { closeProductType, tidyProductType } from "./product-type-match";
import { splitDepositLines } from "./receipt-deposits";
import {
	NonPurchaseError,
	shouldRefuseAsNonPurchase,
} from "./receipt-purchase-check";
import { chargedCents, settleReceipt } from "./receipt-settlement";
import {
	CATEGORY_IDS,
	type CategoryId,
	getSubcategoriesForCategory,
	isNotFood,
	SUBCATEGORY_NAMES,
	subcategoryNamed,
} from "./receipt-taxonomy";
import { type ReconciliationResult, reconcileReceipt } from "./reconciliation";
import { noPickOf, pickOf, type ScanPick } from "./scan-pick";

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

export function getOpenAIClient(): OpenAI {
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

/**
 * What the model says one item is: a product on the list or, when it finds
 * none, one to add. Everything is `""` when the name says nothing.
 *
 * `product` is checked against the list in code (`classifiedItem`) rather than
 * by an enum of its 714 names. OpenAI prepares an answer format the first time
 * it sees it, for up to a minute on a big one, and forgets it after a while.
 * An app that scans now and then would wait for that often, out of the 25s this
 * pass may have left (`SECOND_READ_TIMEOUT_MS`), and lose the upload.
 */
const ClassifiedAnswerSchema = z
	.object({
		product: z.string(),
		suggestedName: z.string(),
		suggestedSubcategory: z.enum(["", ...SUBCATEGORY_NAMES]),
	})
	.strict();

type ClassifiedAnswer = z.infer<typeof ClassifiedAnswerSchema>;

/**
 * Pass 2's whole answer: whether this is a purchase at all, plus one product
 * per line. It rides alongside the per-item work rather than in a call of its
 * own — Pass 2 is already reading every product name with the store name, which
 * is the whole evidence the `isPurchase` judgement has — so it costs no extra
 * call and no extra latency.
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
		items: z.array(ClassifiedAnswerSchema).min(1),
	})
	.strict();

/**
 * Where one item is filed, as the rest of the app sees it. Any of it can change
 * on review, and it is resolved again at the write boundary rather than trusted.
 */
type ClassifiedItem = {
	category: CategoryId;
	/** A name on the category's list, or `""` until someone picks one. */
	subcategory: string;
	productType: string;
	/**
	 * Whether this line is food or drink. This app tracks food only, so a
	 * sweater or a bottle of detergent on a grocery receipt is `false` — the
	 * review screen then flags it for removal (`review-questions.ts`). A line the
	 * user keeps anyway stays in the receipt total but out of every food
	 * insight; it is never dropped.
	 */
	pantryRelevant: boolean;
};

/** Pass 2's whole answer: the purchase verdict plus one row per line. */
export type ReceiptClassification = {
	isPurchase: boolean;
	items: (ClassifiedItem & { scanPick: ScanPick })[];
};

/**
 * The product list goes in whole, and first, with everything that differs per
 * receipt last: OpenAI charges less for a beginning it has just read.
 *
 * The rules name products and subcategories as the list spells them, in double
 * quotes. Exported for `openai.server.test.ts`, which fails on a quoted name
 * the list no longer has, and for `scripts/check-scan-picks.ts`, which measures
 * how often the picks are right. None of that script's names are used as an
 * example here, or it would measure how well the model copies.
 */
export function buildClassificationPrompt(
	storeName: string,
	rawNames: string[],
): string {
	const list = CATEGORY_IDS.flatMap((category) =>
		getSubcategoriesForCategory(category).map(
			(subcategory) =>
				`- ${subcategory}: ${listedNamesIn(category, subcategory).join(", ")}`,
		),
	).join("\n");

	const numberedItems = rawNames
		.map((name, i) => `${i + 1}. ${name}`)
		.join("\n");

	// copy-lexicon-ignore: model-facing prompt, not UI copy
	return `You file the items of a grocery receipt for an app that tracks what a household buys to eat and drink. For each item, find the product it is on the list below.

The list, as "subcategory: products":
${list}

Return one object per item, in the order given:
- product: the product on the list that the item is, spelled exactly as it is there. Empty when the list has none that fits.
- suggestedName: only when product is empty, a product to add to the list for this item. Short, plain English, in the style of the list: what it is, with no brand, size or packaging.
- suggestedSubcategory: only when product is empty, the subcategory that product belongs in.

Rules:
1. Decide what the item physically is, from its whole name and the store. One word in a name is often a brand, variety, flavour, shape or scent: a mango yogurt is "Flavoured yogurt" and a lemon floor cleaner is "Cleaning products".
2. Names are cut short and often not in English, mostly in Portuguese or Spanish. Read them in their own language, where a word can mean something else than it looks like. A name you can only half read still gets your best single answer.
3. Pick the most specific product the name supports, and nothing more specific than it says. A name that doesn't say which kind gets the general product: "Turkey" for turkey with no cut named, "Tea" for tea of no named kind.
4. A kind the list doesn't have is the general product too, when there is one: comté is "Cheese", and salsify is "Vegetables".
5. Leave product empty when the list has neither the kind nor a general product for it, and suggest one. Don't settle for a product that is only related: black garlic is not "Garlic".
6. Fresh, dried, canned, frozen, smoked and ready-to-eat versions of a food are different products: "Mackerel", "Canned mackerel", "Smoked fish" and "Frozen fish". Frozen is often printed as "cong" or "ultracong". Fish in oil, brine or tomato sauce is canned.
7. Plant-based versions of meat, milk, yogurt and cheese have products of their own, and so do alcohol-free drinks.
8. Use a baby product only when the name says baby, infant or toddler, or is a formula milk.
9. Bars, powders, puddings and drinks sold for their protein have products of their own.
10. Anything that isn't food or drink is under "Not Food", pet food and tobacco included. When nothing there names it, it is "Other non-food". Alcohol is a drink.
11. When a name says nothing at all about what the item is, such as a bare code, leave all three empty. A person will choose.

Also return isPurchase. It is true when the receipt records goods or services actually bought, as line items with an amount paid. It is false for a coupon, discount voucher, loyalty or points statement, gift-card balance, address-update slip or marketing insert, even when it is printed on receipt paper with a store name and header and the items below read like real ones.

Store: ${storeName}

Items (${rawNames.length}, so return exactly ${rawNames.length} objects):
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

/** Every name on the list, to find one that is spelled a little differently. */
const LISTED_NAMES = LISTED_PRODUCTS.map(({ name }) => name);

/** The listed product a name from the model means: the same name, or a plural or typo of it. */
function listedProductMeant(name: string): ListedProduct | undefined {
	return (
		listedProductNamed(name) ??
		listedProductNamed(closeProductType(name, LISTED_NAMES) ?? "")
	);
}

/**
 * One item, filed by the model's answer. A listed product brings its own
 * category, subcategory and food flag, whatever else the model said.
 *
 * Nothing has to be on the list for this to work: a product that isn't is taken
 * as one to add, and a suggestion that is on the list is the listed product.
 */
function classifiedItem(
	rawName: string,
	answer: ClassifiedAnswer,
): ReceiptClassification["items"][number] {
	const listed =
		listedProductMeant(answer.product) ??
		listedProductMeant(answer.suggestedName);
	if (listed) {
		const { category, subcategory, name } = listed;
		return {
			category,
			subcategory,
			productType: name,
			pantryRelevant: !isNotFood(listed),
			scanPick: pickOf(rawName, listed),
		};
	}

	const name = tidyProductType(answer.suggestedName || answer.product);
	const home = subcategoryNamed(answer.suggestedSubcategory);
	const category = home?.category ?? "OTHER";
	const subcategory = home?.name ?? "";
	return {
		category,
		subcategory,
		productType: name,
		pantryRelevant: !isNotFood({ category, subcategory }),
		scanPick: noPickOf(
			rawName,
			name === ""
				? undefined
				: { name, ...(home && { subcategoryId: home.id }) },
		),
	};
}

/**
 * Pass 2's answers as filed items. The schema can't promise one answer per
 * product sent, as that depends on the receipt, and with one missing there is
 * no telling which.
 *
 * Exported for `openai.server.test.ts`.
 */
export function classifiedItems(
	rawNames: string[],
	answers: ClassifiedAnswer[],
): ReceiptClassification["items"] {
	if (answers.length !== rawNames.length) {
		console.error(
			`Classification returned ${answers.length} items, expected ${rawNames.length}`,
		);
		throw new Error("Couldn't read this receipt. Try again.");
	}
	return answers.map((answer, i) => classifiedItem(rawNames[i], answer));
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
		/**
		 * What the scan made of the name, for review to ask about. Absent once the
		 * account's own learned answer has replaced it, on an item added by hand,
		 * and on a receipt scanned before there was a product list.
		 */
		scanPick?: ScanPick;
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
 * mapped to the canonical one), Pass 2's before `classifiedItems` looks
 * anything up on the product list. A saved receipt can differ from it through the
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
 * They were measured with prompt v1. The live prompt is v4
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

/**
 * The models Pass 2 can run on, each with the settings it takes: an older one
 * refuses `reasoning` outright. `low`, because the answer may have to come
 * quickly — see `SECOND_READ_TIMEOUT_MS`.
 *
 * `npm run scan:check-picks` measures them against each other. On 2026-12-29,
 * one full run each over its 123 names, 18 to a call:
 *
 * - `gpt-6-luna`: 117 right, 3.8s a call on average
 * - `gpt-5.4-mini`: 107 right, 7.5s
 * - `gpt-4o-mini`: 67 right, 5.1s. An earlier run stopped partway, on an
 *   answer that was one item short.
 *
 * OpenAI shuts `gpt-4o-mini-2024-07-18` down on 14 January 2027
 * (https://developers.openai.com/api/docs/deprecations). `gpt-6-luna` has no
 * dated version to pin, so it can change under this name: measure it again if
 * its picks get worse.
 */
export const CLASSIFICATION_MODELS = {
	"gpt-4o-mini-2024-07-18": {},
	[EXTRACTION_MODEL]: { reasoning: { effort: "low" } },
	"gpt-6-luna": { reasoning: { effort: "low" } },
} as const satisfies Record<string, { reasoning?: Reasoning }>;

export type ClassificationModel = keyof typeof CLASSIFICATION_MODELS;

/** Text-only, so a cheaper model than the one that reads the file will do. */
const CLASSIFICATION_MODEL: ClassificationModel = "gpt-6-luna";
/**
 * Classifies when OpenAI answers `CLASSIFICATION_MODEL` with an error, which
 * is every time once OpenAI has shut that model down. Without this, every scan
 * would fail from that day on, its upload deleted.
 *
 * The model that has just read the receipt, so there is no new one to depend
 * on. It costs more than the one it stands in for.
 */
const CLASSIFICATION_FALLBACK: ClassificationModel = EXTRACTION_MODEL;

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
	// Nothing charged is what a coupon looks like, and is what gets it refused
	// (`receipt-purchase-check.ts`). A second try at one could only make up a
	// total that fits its made-up items, and get it past that check.
	if (chargedCents(first.receipt) <= 0) return undefined;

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

/** One classification by one model, and what it cost in tokens. */
export async function classifyWith(
	client: OpenAI,
	model: ClassificationModel,
	storeName: string,
	rawNames: string[],
): Promise<{
	classification: ReceiptClassification;
	output: unknown;
	model: ClassificationModel;
	usage: ResponseUsage | undefined;
}> {
	const response = await withReadableSchemaError("item classification", () =>
		client.responses.parse({
			model,
			...CLASSIFICATION_MODELS[model],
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
		console.error("Classification returned no content");
		throw new Error("Couldn't read this receipt. Try again.");
	}

	return {
		classification: {
			isPurchase: parsed.isPurchase,
			items: classifiedItems(rawNames, parsed.items),
		},
		output: parsed,
		model,
		usage: response.usage,
	};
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
) {
	try {
		return await classifyWith(
			client,
			CLASSIFICATION_MODEL,
			storeName,
			rawNames,
		);
	} catch (error) {
		// The SDK gives an error a status only when OpenAI sent one.
		if (!(error instanceof OpenAI.APIError) || error.status === undefined) {
			throw error;
		}
		console.warn(
			`Classifying with ${CLASSIFICATION_FALLBACK} instead: ${describeError(error)}`,
		);
		return classifyWith(client, CLASSIFICATION_FALLBACK, storeName, rawNames);
	}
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
 * items don't come to the total; Pass 2 finds each item's raw name on the
 * product list over text only — which also says whether it is food — and judges
 * whether the slip is a purchase at all, so all of that can later be improved
 * and re-run without re-reading any file.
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
		// array, corroborated by nothing having been charged. Refused here the same
		// way a non-EUR receipt is a few lines up in `extractOneReceipt` — the
		// throw becomes a "replace the file" failure in `ingestReceiptFile`.
		// An `isPurchase: false` that *did* have a total paid is left to reach
		// review, where the cue is dismissible.
		if (
			shouldRefuseAsNonPurchase({
				isPurchase: classification.isPurchase,
				chargedCents: chargedCents(extraction),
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
