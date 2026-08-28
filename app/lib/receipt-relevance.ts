/**
 * Receipt relevance: what kind of receipt this is, and whether it belongs in
 * the grocery insights.
 *
 * These two facts were always in the extraction contract — `receiptKind` and
 * `pantryRelevant` are required fields of `canonicalReceiptSchema` — but
 * nothing ever grounded them. The extraction prompt's first rule is *"Read
 * only what is printed — never infer"*, and relevance is pure inference, so
 * the model filled them with whatever the paper happened to say: dev artifacts
 * returned `"Fatura Simplificada"`, `"FATURA SIMPLIFICADA"`, `"grocery
 * receipt"` and `"receipt"` — zero overlap with the gold set's own vocabulary.
 * They were parsed and then discarded.
 *
 * So relevance is decided in Pass 2 (classification) instead, which is where
 * inference belongs and which is app-only: `app/lib/prompts/extract.v1.md`
 * stays byte-identical, and its hash — the thing that makes all 34 stored
 * bench runs comparable — survives untouched.
 *
 * The vocabulary below is the gold set's, not a fresh invention, so a future
 * bench task can score this pass against labels that already exist.
 */

/**
 * The kinds of receipt this app recognises.
 *
 * The first seven are exactly the labels the gold set uses. `other` is the
 * app's own addition: a closed enum with no escape hatch would push a receipt
 * that is none of these into the nearest wrong bucket, and "none of these" is
 * a more honest answer than a mis-file. Gold never uses it, so a prediction of
 * `other` simply scores wrong there — which is the correct outcome.
 */
export const RECEIPT_KINDS = [
	"grocery",
	"food-service",
	"transport",
	"department-store",
	"personal-care",
	"confectionery",
	"variety",
	"other",
] as const;

export type ReceiptKind = (typeof RECEIPT_KINDS)[number];

/**
 * What a receipt is assumed to be when nothing says otherwise — a draft
 * written before this field existed, or a hand-added line. Grocery, because
 * this is a grocery app and the pre-relevance behaviour was to count
 * everything; defaulting to anything else would silently drop the two receipts
 * already in the database out of every insight.
 */
export const DEFAULT_RECEIPT_KIND: ReceiptKind = "grocery";

const RECEIPT_KIND_SET = new Set<string>(RECEIPT_KINDS);

export function isReceiptKind(value: unknown): value is ReceiptKind {
	return typeof value === "string" && RECEIPT_KIND_SET.has(value);
}

/** Reads a kind off stored JSON, falling back rather than throwing. */
export function toReceiptKind(value: unknown): ReceiptKind {
	return isReceiptKind(value) ? value : DEFAULT_RECEIPT_KIND;
}

/** Human-readable labels — the enum values are wire values, not UI copy. */
export const RECEIPT_KIND_LABELS: Record<ReceiptKind, string> = {
	grocery: "Groceries",
	"food-service": "Restaurant or café",
	transport: "Transport",
	"department-store": "Department store",
	"personal-care": "Personal care",
	confectionery: "Confectionery",
	variety: "Variety store",
	other: "Something else",
};

/**
 * What Pass 2 is told each kind means. Kept beside the vocabulary rather than
 * inlined in the prompt so the definitions and the enum cannot drift apart —
 * a name added above without a definition is a type error here.
 */
export const RECEIPT_KIND_DEFINITIONS: Record<ReceiptKind, string> = {
	grocery: "a supermarket or food shop selling provisions to take home",
	"food-service":
		"a restaurant, café, bar or takeaway — food and drink served or prepared to consume, not provisions",
	transport: "fuel, parking, tolls, fares or tickets",
	"department-store":
		"a general or clothing retailer whose main business is not food",
	"personal-care": "a pharmacy, drugstore, or health and beauty shop",
	confectionery: "a bakery, pastry shop, chocolatier or sweet shop",
	variety:
		"a discount or general store selling groceries alongside a wide mix of non-food goods",
	other: "none of the above",
};

/**
 * The one-line warning shown at review when Pass 2 says a receipt is not about
 * groceries. Descriptive and reversible — it names what the model thought and
 * leaves the decision with the user, because the model is guessing from a
 * store name and a list of products and is sometimes simply wrong.
 */
export function describeNonPantryReceipt(kind: ReceiptKind): string {
	return kind === "grocery" || kind === "other"
		? "This does not look like a grocery receipt."
		: `This looks like a ${RECEIPT_KIND_LABELS[kind].toLowerCase()} receipt, not groceries.`;
}
