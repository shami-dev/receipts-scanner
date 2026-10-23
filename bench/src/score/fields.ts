/**
 * Field-level comparison, and the convention bridge that makes two
 * extractors with different discount shapes comparable at all.
 *
 * bench/README.md: "Gold and the app currently disagree on discounts by
 * design" — gold records gross + discount separately, while the app asks the
 * model for a post-discount price. Both are reduced here to `netTotalCents`,
 * derivable from either convention, so the money comparison is convention-
 * free. An adapter that only reports a net price has `grossPriceCents` and
 * `discountCents` scored `not-attempted` — never `wrong` — and the report
 * carries the not-attempted set so a lossy adapter is not flattered by high
 * accuracy over fewer fields.
 *
 * Deliberately unscored schema fields: `barcode` (its GTIN-ness is
 * unconfirmed by design), `rawNameFromTextLayer` (an alternative accepted
 * reading, not a target), `lowConfidence` (transcription metadata),
 * `originalUnitPriceCents` / `loyaltyDiscountCents` / `discountPercent`
 * (discount-shape detail that is already captured by gross/discount/net),
 * `isDeposit` (the app's flag for a line gold also marks
 * `lineKind: "deposit"`, which is scored — though no gold receipt has a
 * deposit line yet), and `receiptKind` /
 * `pantryRelevant` (classification — Bench B).
 */

import type { CanonicalLine, CanonicalReceipt } from "../schema";
import { namesMatch } from "./normalize";

/** How an adapter reports discounts. Declared per adapter, not guessed per receipt. */
export type DiscountConvention = "net-only" | "gross-and-discount";

/**
 * The finest `transactionDate` an adapter can return. The canonical contract
 * is a full `YYYY-MM-DDTHH:MM:SS` timestamp, but a fixed-schema doc parser
 * may expose a date field and no time field at all — Textract's
 * `INVOICE_RECEIPT_DATE` is one. Comparing such a tool at second precision
 * scores it 0% on a field it never claimed to read, which is a measurement
 * artefact, not a finding; `"day"` compares the date half only. This is the
 * same shape of convention bridge as `DiscountConvention` — declared per
 * adapter, never inferred per receipt.
 *
 * It sets what `transactionDate` is scored at. It does **not** decide whether
 * the day is scored at all: `transactionDay` below always compares the date
 * half, for every adapter, so the two columns read side by side separate
 * "landed on the wrong day" from "read the day and not the clock".
 */
export type DateGranularity = "second" | "day";

export const LINE_FIELDS = [
	"rawName",
	"quantity",
	"unit",
	"unitPriceCents",
	"netTotalCents",
	"grossPriceCents",
	"discountCents",
	"taxClass",
	"taxRatePercent",
	"ean",
	"storeProductCode",
	"storeSection",
	"lineKind",
] as const;
export type LineField = (typeof LINE_FIELDS)[number];

export const RECEIPT_FIELDS = [
	"storeName",
	"storeAddress",
	"transactionDate",
	"transactionDay",
	"currency",
	"totalPaidCents",
	"totalSavingsCents",
	"basketDiscountCents",
] as const;
export type ReceiptField = (typeof RECEIPT_FIELDS)[number];

export type ScoredField = LineField | ReceiptField;

/**
 * The receipt-level fields `receiptExact` requires. `storeAddress` is scored
 * per-field but left out: a receipt prints two addresses (the store's and the
 * legal seat's) and gold records the store's, so a formatting difference is
 * not the same class of error as misreading the total. `transactionDay` is out
 * for a different reason — it is the same reading as `transactionDate` at
 * coarser precision, and counting both would weight the date twice.
 */
export const HEADLINE_RECEIPT_FIELDS: readonly ReceiptField[] = [
	"storeName",
	"transactionDate",
	"currency",
	"totalPaidCents",
];

/**
 * `correct` / `wrong` need no comment. `missing` and `fabricated` are split
 * out from `wrong` because they are different failures: one drops printed
 * information, the other invents information the receipt never carried, and
 * the second is the more dangerous of the two. `not-attempted` is a field
 * this adapter structurally cannot report; `not-applicable` is a field
 * neither side claims (most lines carry no EAN) — both stay out of the
 * accuracy denominator.
 */
export type FieldVerdict =
	| "correct"
	| "wrong"
	| "missing"
	| "fabricated"
	| "not-attempted"
	| "not-applicable";

/** Verdicts that count against accuracy; the other three are excluded from its denominator. */
export function isFailure(verdict: FieldVerdict): boolean {
	return (
		verdict === "wrong" || verdict === "missing" || verdict === "fabricated"
	);
}

export function isScored(verdict: FieldVerdict): boolean {
	return verdict === "correct" || isFailure(verdict);
}

export type CompareOptions = {
	discountConvention: DiscountConvention;
	/** Defaults to `"second"` — the canonical contract's own precision. */
	dateGranularity?: DateGranularity;
	/** Fields this adapter cannot express at all — e.g. a doc parser with no `taxClass` in its schema. */
	notAttempted?: readonly ScoredField[];
};

/**
 * The convention bridge. Under `gross-and-discount` the net is derived so a
 * wrong gross/discount split that still nets out correctly is caught by the
 * gross and discount verdicts rather than by this one; under `net-only` the
 * mapper's gross/discount are filler and only the printed net is real.
 */
export function netTotalCents(
	line: CanonicalLine,
	convention: DiscountConvention,
): number {
	return convention === "net-only"
		? line.totalPriceCents
		: line.grossPriceCents - line.discountCents;
}

const EPSILON = 1e-9;

function numbersEqual(a: number, b: number): boolean {
	return Math.abs(a - b) < EPSILON;
}

/** Tax markers are a column, and stores parenthesise it (Continente's `(A)`). The code is `A` either way. */
function normalizeTaxClass(taxClass: string): string {
	return taxClass
		.trim()
		.replace(/^\((.*)\)$/, "$1")
		.trim()
		.toUpperCase();
}

/** At `"day"` granularity the time half is ignored on both sides, never just on the prediction's. */
function datesMatch(
	gold: string,
	predicted: string,
	granularity: DateGranularity,
): boolean {
	if (granularity === "second") return gold === predicted;
	return gold.slice(0, 10) === predicted.slice(0, 10);
}

function normalizeText(value: string): string {
	return value
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.trim()
		.replace(/\s+/gu, " ")
		.toUpperCase();
}

/** Both-present → correct/wrong; one-sided → missing/fabricated; both-absent → caller's choice. */
function compareOptional<T>(
	goldValue: T | undefined | null,
	predValue: T | undefined | null,
	equal: (a: T, b: T) => boolean,
	bothAbsent: FieldVerdict,
): FieldVerdict {
	const goldHas = goldValue !== undefined && goldValue !== null;
	const predHas = predValue !== undefined && predValue !== null;
	if (!goldHas && !predHas) return bothAbsent;
	if (!predHas) return "missing";
	if (!goldHas) return "fabricated";
	return equal(goldValue as T, predValue as T) ? "correct" : "wrong";
}

/**
 * Where a rendered page and its own text layer disagree, gold records the
 * fuller string in `rawNameFromTextLayer` and the clipped one in `rawName`
 * (bench/README.md's `lidl-A` case). Either is a correct reading, so both
 * are accepted targets.
 */
function matchesGoldName(gold: CanonicalLine, predictedName: string): boolean {
	if (namesMatch(gold.rawName, predictedName)) return true;
	return (
		gold.rawNameFromTextLayer !== undefined &&
		namesMatch(gold.rawNameFromTextLayer, predictedName)
	);
}

/** `lineKind` defaults to `product` and is only written when a line is something else (bench/README.md). */
function resolveLineKind(line: CanonicalLine): string {
	return line.lineKind ?? "product";
}

export function compareLine(
	gold: CanonicalLine,
	predicted: CanonicalLine,
	options: CompareOptions,
): Record<LineField, FieldVerdict> {
	const notAttempted = new Set<ScoredField>(options.notAttempted ?? []);
	const goldNet = netTotalCents(gold, "gross-and-discount");
	const predNet = netTotalCents(predicted, options.discountConvention);
	const goldKind = resolveLineKind(gold);
	const predKind = resolveLineKind(predicted);

	const verdicts: Record<LineField, FieldVerdict> = {
		rawName: matchesGoldName(gold, predicted.rawName) ? "correct" : "wrong",
		quantity: compareOptional(
			gold.quantity,
			predicted.quantity,
			numbersEqual,
			"correct",
		),
		unit: gold.unit === predicted.unit ? "correct" : "wrong",
		unitPriceCents: compareOptional(
			gold.unitPriceCents,
			predicted.unitPriceCents,
			(a, b) => a === b,
			"correct",
		),
		netTotalCents: goldNet === predNet ? "correct" : "wrong",
		grossPriceCents:
			options.discountConvention === "net-only"
				? "not-attempted"
				: gold.grossPriceCents === predicted.grossPriceCents
					? "correct"
					: "wrong",
		discountCents:
			options.discountConvention === "net-only"
				? "not-attempted"
				: gold.discountCents === predicted.discountCents
					? "correct"
					: "wrong",
		taxClass:
			normalizeTaxClass(gold.taxClass) === normalizeTaxClass(predicted.taxClass)
				? "correct"
				: "wrong",
		taxRatePercent: numbersEqual(gold.taxRatePercent, predicted.taxRatePercent)
			? "correct"
			: "wrong",
		ean: compareOptional(
			gold.ean,
			predicted.ean,
			(a, b) => a.trim() === b.trim(),
			"not-applicable",
		),
		storeProductCode: compareOptional(
			gold.storeProductCode,
			predicted.storeProductCode,
			(a, b) => a.trim() === b.trim(),
			"not-applicable",
		),
		storeSection: compareOptional(
			gold.storeSection,
			predicted.storeSection,
			(a, b) => normalizeText(a) === normalizeText(b),
			"not-applicable",
		),
		// Both defaulting to `product` is agreement about nothing, so it stays
		// out of the denominator the same way an absent EAN does.
		lineKind:
			goldKind === "product" && predKind === "product"
				? "not-applicable"
				: goldKind === predKind
					? "correct"
					: "wrong",
	};

	for (const field of LINE_FIELDS) {
		if (notAttempted.has(field)) verdicts[field] = "not-attempted";
	}
	return verdicts;
}

export function compareReceiptFields(
	gold: CanonicalReceipt,
	predicted: CanonicalReceipt,
	options: CompareOptions,
): Record<ReceiptField, FieldVerdict> {
	const notAttempted = new Set<ScoredField>(options.notAttempted ?? []);

	const verdicts: Record<ReceiptField, FieldVerdict> = {
		storeName:
			normalizeText(gold.store.name) === normalizeText(predicted.store.name)
				? "correct"
				: "wrong",
		storeAddress:
			normalizeText(gold.store.address) ===
			normalizeText(predicted.store.address)
				? "correct"
				: "wrong",
		transactionDate: datesMatch(
			gold.transactionDate,
			predicted.transactionDate,
			options.dateGranularity ?? "second",
		)
			? "correct"
			: "wrong",
		// Always `"day"`, never the adapter's declared granularity — the point
		// of the column is that it is the same question asked of every config.
		// For a `"day"` adapter it necessarily restates `transactionDate`;
		// `score/report.ts`'s per-field section says so, so a reader does not
		// take the pair for two independent readings.
		transactionDay: datesMatch(
			gold.transactionDate,
			predicted.transactionDate,
			"day",
		)
			? "correct"
			: "wrong",
		currency:
			gold.currency.toUpperCase() === predicted.currency.toUpperCase()
				? "correct"
				: "wrong",
		totalPaidCents:
			gold.totalPaidCents === predicted.totalPaidCents ? "correct" : "wrong",
		totalSavingsCents: compareOptional(
			gold.totalSavingsCents,
			predicted.totalSavingsCents,
			(a, b) => a === b,
			"not-applicable",
		),
		basketDiscountCents: compareOptional(
			gold.basketDiscountCents,
			predicted.basketDiscountCents,
			(a, b) => a === b,
			"not-applicable",
		),
	};

	for (const field of RECEIPT_FIELDS) {
		if (notAttempted.has(field)) verdicts[field] = "not-attempted";
	}
	// A tool that cannot report a date cannot report the day inside one, so
	// `transactionDay` follows `transactionDate` rather than asking every
	// adapter to declare the pair. No adapter declares either today; this
	// exists so the first one that does cannot score 0% on a derived field.
	if (verdicts.transactionDate === "not-attempted") {
		verdicts.transactionDay = "not-attempted";
	}
	return verdicts;
}

/** All fields the options declare unscorable, for the report's `fields-not-attempted` column. */
export function notAttemptedFields(options: CompareOptions): ScoredField[] {
	const fields = new Set<ScoredField>(options.notAttempted ?? []);
	if (options.discountConvention === "net-only") {
		fields.add("grossPriceCents");
		fields.add("discountCents");
	}
	// Mirrors the inheritance in `compareReceiptFields`, so a hard failure and
	// a scored receipt agree about which fields this adapter never attempted.
	if (fields.has("transactionDate")) fields.add("transactionDay");
	return [...fields].sort();
}
