import { describeCount, formatAmount } from "~/lib/format";
import { itemLook } from "~/lib/item-look";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import type { DraftReconciliation } from "~/lib/review-reconciliation";

const signed = (cents: number): string =>
	formatAmount(cents).replace("-", "\u2212");

/**
 * The foot of the receipt. Items are at their printed prices, so that they,
 * less the discounts, with the deposits and what was removed here, come to the
 * total paid.
 */
export function SlipSums({
	draft,
	sums: { linesTotalCents, discountCents, depositCents },
}: {
	draft: ReceiptDraft;
	sums: DraftReconciliation;
}) {
	const { items, excludedCents, totalPaidCents, totalPaidInput } = draft;
	const count = describeCount(items.length, "item");
	const itemsCents = linesTotalCents + discountCents;
	const extras: [string, number][] = [
		["Discounts", -discountCents],
		["Bottle deposits", depositCents],
		["Removed by you", excludedCents],
	];
	const added = extras.filter(([, cents]) => cents !== 0);
	// Items that come to the total by themselves don't need a sum of their own.
	const isOneSum = added.length === 0 && itemsCents === totalPaidCents;
	const lines = isOneSum ? [] : [[count, itemsCents] as const, ...added];
	return (
		<dl data-line="total" className="slip-sums">
			{lines.map(([name, cents]) => (
				<div key={name}>
					<dt>{name}</dt>
					<dd>{signed(cents)}</dd>
				</div>
			))}
			<div data-face className="slip-paid">
				<dt>
					Total paid
					{isOneSum && (
						<span className="font-medium text-base">{`, ${count}`}</span>
					)}
				</dt>
				<dd>{totalPaidInput.trim() === "" ? "–" : signed(totalPaidCents)}</dd>
			</div>
		</dl>
	);
}

/** A stripe for every item, as wide as its price, in its food group's colour. */
export function SlipCode({ items }: Pick<ReceiptDraft, "items">) {
	return (
		<div className="slip-code mx-1 mt-4 h-11" aria-hidden="true">
			{items.map(({ id, item }) => (
				<i
					key={id}
					style={{
						flexGrow: Math.max(1, Math.sqrt(item.totalPriceCents)),
						background: itemLook(item).color,
					}}
				/>
			))}
		</div>
	);
}
