/**
 * The review screen's *live* reconciliation check.
 *
 * `reconcileReceipt`'s `total` oracle already computes the lines-versus-total
 * gap the review design draws, and it ran once at extraction time — but that
 * result (`extracted.receipt.reconciliation`) is a snapshot that goes stale the
 * moment a reviewer edits a price. So this re-runs the same shared oracle over
 * the current draft on every render.
 *
 * Only the `total` oracle is surfaced. The other three (`vat-class`, `savings`,
 * `ean`) have no representation in the review UI and are deliberately left
 * unrendered.
 *
 * Everything here is client-safe: `reconcileReceipt` and `toReconciliationReceipt`
 * are pure and not `*.server.ts`, and zod already ships to the browser via
 * `receipt-upload.ts`, so wiring this into the route adds nothing to the bundle
 * that was not already there.
 */
import type { CanonicalReceipt } from "~/lib/extraction-schema";
import { toReconciliationReceipt } from "~/lib/extraction-schema";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import { reconcileReceipt } from "~/lib/reconciliation";

export interface DraftReconciliation {
	/**
	 * The line totals summed and netted against any basket-level discount — the
	 * figure the "Lines add up to" field shows. This mirrors `checkTotal`'s
	 * `expected` (`reconciliation.ts`); the oracle does not expose it, so it is
	 * recomputed here and must track any change to how `checkTotal` forms it.
	 */
	linesTotalCents: number;
	/**
	 * `true` when the `total` oracle passes: the lines equal the total paid, or
	 * land within the half-cent-per-weighed-line rounding tolerance the oracle
	 * allows. The cue is shown only when this is `false`.
	 */
	matches: boolean;
	/**
	 * `(totalPaidCents − excludedCents) − linesTotalCents` — netted against
	 * whatever the reviewer has already removed this session, so it agrees
	 * with `matches` even when a removal only partly explains a real gap.
	 * Positive: the total is above the lines, so a line looks missing.
	 * Negative: the lines overshoot it. Only meaningful when `matches` is
	 * `false`.
	 */
	gapCents: number;
}

/**
 * Runs the shared `total` oracle over the current draft. The rounding tolerance
 * is the oracle's — `matches` is its verdict, not a threshold reimplemented here.
 */
export function reconcileDraft(draft: ReceiptDraft): DraftReconciliation {
	// `toReconciliationReceipt` wants a `CanonicalReceipt` and only reads the
	// totals, the basket discount, and each line's money — all of which the
	// draft carries. `satisfies` documents the shape; it is not parse-valid
	// (an empty `items` list or a noon-UTC `transactionDate` would fail the
	// schema at runtime), but nothing here calls `.parse()`. `receiptKind` /
	// `pantryRelevant` are required by the shared extraction contract but the
	// app does not carry them on the draft (food-only tracker), so inert
	// placeholders stand in — `toReconciliationReceipt` never reads them.
	const canonical = {
		store: { name: draft.store.name, address: draft.store.address ?? "" },
		transactionDate: draft.transactionDate,
		currency: draft.currency,
		receiptKind: "receipt",
		pantryRelevant: true,
		totalPaidCents: draft.totalPaidCents,
		basketDiscountCents: draft.basketDiscountCents,
		items: draft.items.map((entry) => entry.item),
	} satisfies CanonicalReceipt;

	const input = toReconciliationReceipt(canonical);
	const linesTotalCents =
		input.items.reduce((sum, item) => sum + item.totalPriceCents, 0) -
		(input.basketDiscountCents ?? 0);

	// Items removed this session (`draft.excludedCents`) already explain part
	// of any gap between the lines and the total — net them out before asking
	// the oracle whether what's left still looks wrong, so a gap the reviewer
	// caused on purpose does not re-trigger the cue. `gapCents` below uses the
	// same adjusted total, so it stays consistent with `matches` even when a
	// removal only partly explains a real mismatch (can go negative if
	// removals exceed the printed total — `checkTotal` handles that the same
	// as any other overshoot).
	const adjustedTotalPaidCents = input.totalPaidCents - draft.excludedCents;
	const adjustedInput = { ...input, totalPaidCents: adjustedTotalPaidCents };
	const totalFailed = reconcileReceipt(adjustedInput).failures.some(
		(failure) => failure.oracle === "total",
	);

	return {
		linesTotalCents,
		matches: !totalFailed,
		gapCents: adjustedTotalPaidCents - linesTotalCents,
	};
}
