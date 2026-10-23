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
import { lineDiscountCents } from "~/lib/line-discount";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import { reconcileReceipt } from "~/lib/reconciliation";

export interface DraftReconciliation {
	/**
	 * The line totals summed and netted against any basket-level discount — the
	 * figure the Items footer shows. This mirrors `checkTotal`'s
	 * `expected` (`reconciliation.ts`); the oracle does not expose it, so it is
	 * recomputed here and must track any change to how `checkTotal` forms it.
	 */
	linesTotalCents: number;
	/**
	 * Everything taken off the lines' printed prices: each line's discount
	 * plus any basket-level one. The footer shows `Items` as
	 * `linesTotalCents + discountCents` above a `Discounts` row of this, so
	 * the two subtract back to exactly `linesTotalCents` by construction.
	 */
	discountCents: number;
	/**
	 * The receipt's deposits, signed (`ReceiptDraft.depositCents`). The footer
	 * shows them as their own row after Discounts: they count towards the
	 * total paid but are not items.
	 */
	depositCents: number;
	/**
	 * `true` when the `total` oracle passes: the lines equal the total paid, or
	 * land within the half-cent-per-weighed-line rounding tolerance the oracle
	 * allows. The cue is shown only when this is `false`.
	 */
	matches: boolean;
	/**
	 * `(totalPaidCents − excludedCents) − (linesTotalCents + depositCents)` —
	 * netted against whatever the reviewer has already removed this session,
	 * so it agrees with `matches` even when a removal only partly explains a
	 * real gap.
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

	const lineInput = toReconciliationReceipt(canonical);
	// The deposit goes to the oracle as one more line, so `matches` covers
	// `Items − Discounts + Deposits = Total paid` with the oracle's own
	// tolerance; it is left out of `linesTotalCents`, which is the items alone.
	const input = {
		...lineInput,
		items: [
			...lineInput.items,
			...(draft.depositCents !== 0
				? [
						{
							rawName: "Deposits",
							grossPriceCents: draft.depositCents,
							discountCents: 0,
							totalPriceCents: draft.depositCents,
						},
					]
				: []),
		],
	};
	const linesTotalCents =
		lineInput.items.reduce((sum, item) => sum + item.totalPriceCents, 0) -
		(lineInput.basketDiscountCents ?? 0);
	const discountCents =
		draft.items.reduce((sum, entry) => sum + lineDiscountCents(entry.item), 0) +
		Math.max(0, draft.basketDiscountCents ?? 0);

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
		discountCents,
		depositCents: draft.depositCents,
		matches: !totalFailed,
		gapCents: adjustedTotalPaidCents - linesTotalCents - draft.depositCents,
	};
}

/**
 * Where the lines-versus-total check stands, for the Items footer and the
 * details summary badge — one derivation instead of one per call site.
 *
 * - `match` — the oracle passes.
 * - `no-total` — the total field is blank, so there is nothing to check yet
 *   (a blank total parses to 0 cents and would otherwise flash a bogus gap).
 * - `gap` — an unresolved mismatch; the footer offers its actions.
 * - `dismissed` — the reviewer ticked "It's correct" for this exact gap.
 */
export type TotalsStatus =
	| { kind: "match" }
	| { kind: "no-total" }
	| { kind: "gap"; gapCents: number }
	| { kind: "dismissed"; gapCents: number };

export function totalsStatus(
	reconciliation: DraftReconciliation,
	{ totalEntered, dismissed }: { totalEntered: boolean; dismissed: boolean },
): TotalsStatus {
	if (reconciliation.matches) return { kind: "match" };
	if (!totalEntered) return { kind: "no-total" };
	return {
		kind: dismissed ? "dismissed" : "gap",
		gapCents: reconciliation.gapCents,
	};
}
