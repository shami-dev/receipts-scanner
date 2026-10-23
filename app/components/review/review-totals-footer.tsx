import { CheckIcon } from "~/components/icons";
import { Badge } from "~/components/ui/badge";
import { formatCurrency } from "~/lib/format";
import { formatDeposit } from "~/lib/receipt-deposits";
import type { TotalsStatus } from "~/lib/review-reconciliation";

/**
 * The lines-versus-total verdict as a pill: "Totals match", "€1.20 short",
 * "€0.50 over", "Enter a total to check", or "€0.50 over · marked correct"
 * once the reviewer has ticked "It's correct" for the gap. The answered gap keeps its amount
 * (in a neutral pill) so Items and Total paid disagreeing right above it
 * still reads as intended rather than as a bug. Shared by the Items footer
 * and the details panel's collapsed summary, so both say the same thing.
 */
export function TotalsBadge({
	status,
	currency,
}: {
	status: TotalsStatus;
	currency: string;
}) {
	const gap =
		status.kind === "gap" || status.kind === "dismissed"
			? `${formatCurrency(Math.abs(status.gapCents), currency)} ${status.gapCents > 0 ? "short" : "over"}`
			: "";
	switch (status.kind) {
		case "match":
			return (
				<Badge
					tone="success"
					icon={<CheckIcon aria-hidden className="h-3 w-3" />}
				>
					Totals match
				</Badge>
			);
		case "no-total":
			return <Badge tone="neutral">Enter a total to check</Badge>;
		case "gap":
			return <Badge tone="warning">{gap}</Badge>;
		case "dismissed":
			return <Badge tone="neutral">{gap} · marked correct</Badge>;
	}
}

interface TotalsSumsProps {
	/** Net line total, in cents — `reconcileDraft`'s `linesTotalCents`. */
	linesTotalCents: number;
	/**
	 * Everything taken off the printed prices, in cents — `reconcileDraft`'s
	 * `discountCents`. Items shows the prices before it, so the rows add up.
	 */
	discountCents: number;
	/**
	 * The receipt's deposits, signed, in cents — `reconcileDraft`'s
	 * `depositCents`. Its own row, since a deposit is paid but isn't an item.
	 */
	depositCents: number;
	/** The receipt's printed total, in cents. */
	totalPaidCents: number;
	/**
	 * Cents already explained by lines the reviewer removed this session
	 * (`ReceiptDraft.excludedCents`). Shown as its own row, so Items plus
	 * Removed reads as adding up to Total paid.
	 */
	excludedCents: number;
	currency: string;
	status: TotalsStatus;
}

/**
 * The sums at the bottom of a receipt: the lines' printed prices, the
 * discounts taken off them, the deposits ("+€0.30" charged, "−€0.10"
 * returned), anything removed this session, then Total paid under a dashed
 * rule, with the verdict badge beside it. Items is
 * `linesTotalCents + discountCents`, so Items − Discounts + Deposits +
 * Removed is exactly what the verdict compares with Total paid: a free item
 * (6.80 + 1.20 − 1.20) reads as adding up instead of as 1.20 lost. The review
 * footer adds its controls below; the read-only receipt page shows the sums
 * alone.
 */
export function TotalsSums({
	linesTotalCents,
	discountCents,
	depositCents,
	totalPaidCents,
	excludedCents,
	currency,
	status,
}: TotalsSumsProps) {
	const money = (cents: number) => formatCurrency(cents, currency);
	return (
		<dl className="flex flex-col gap-2 text-sm">
			<div className="flex items-baseline justify-between gap-4">
				<dt className="text-base-content/70">Items</dt>
				<dd className="font-mono">{money(linesTotalCents + discountCents)}</dd>
			</div>
			{discountCents > 0 && (
				<div className="flex items-baseline justify-between gap-4">
					<dt className="text-base-content/70">Discounts</dt>
					<dd className="font-mono">−{money(discountCents)}</dd>
				</div>
			)}
			{depositCents !== 0 && (
				<div className="flex items-baseline justify-between gap-4">
					<dt className="text-base-content/70">Deposits</dt>
					<dd className="font-mono">{formatDeposit(depositCents, currency)}</dd>
				</div>
			)}
			{excludedCents > 0 && (
				<div className="flex items-baseline justify-between gap-4">
					<dt className="text-base-content/70">Removed by you</dt>
					<dd className="font-mono">{money(excludedCents)}</dd>
				</div>
			)}
			<div className="flex items-center justify-between gap-4 border-t border-dashed border-hairline pt-2">
				<dt className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
					Total paid
					<TotalsBadge status={status} currency={currency} />
				</dt>
				<dd className="font-mono font-medium">
					{status.kind === "no-total" ? "—" : money(totalPaidCents)}
				</dd>
			</div>
		</dl>
	);
}

interface ReviewTotalsFooterProps extends TotalsSumsProps {
	/**
	 * "It's correct" ticked or unticked for the current gap — session-only,
	 * nothing is persisted. The caller keys it on the gap, so any edit that
	 * moves the gap unticks it.
	 */
	onReviewedChange: (reviewed: boolean) => void;
	onAddItem: () => void;
}

/**
 * The Items panel's footer, laid out like the bottom of a receipt: the
 * `TotalsSums`, then the review's own controls. A gap adds an "It's correct"
 * checkbox — styled and behaving like the item rows' "I reviewed", a toggle,
 * so unticking brings the warning back. Neither it nor a gap blocks Save. "Add
 * item" closes the footer for any line the scan missed — the one way in,
 * whether or not the totals disagree.
 *
 * The sums are not a live region: they change on every keystroke in a price
 * or the total, and announcing each one would be noise. A visually hidden
 * `<output>` speaks only when a gap appears, as the banner it replaces did
 * on mounting.
 */
export function ReviewTotalsFooter({
	linesTotalCents,
	discountCents,
	depositCents,
	totalPaidCents,
	excludedCents,
	currency,
	status,
	onReviewedChange,
	onAddItem,
}: ReviewTotalsFooterProps) {
	const hasGap = status.kind === "gap";
	const reviewed = status.kind === "dismissed";

	return (
		<div className="flex flex-col gap-4">
			<TotalsSums
				linesTotalCents={linesTotalCents}
				discountCents={discountCents}
				depositCents={depositCents}
				totalPaidCents={totalPaidCents}
				excludedCents={excludedCents}
				currency={currency}
				status={status}
			/>
			<output className="sr-only">
				{hasGap ? "Items don't match the total" : ""}
			</output>

			{/* `checkbox-warning` carries the badge's amber, as the item rows'
			    `checkbox-info` carries theirs. */}
			{(hasGap || reviewed) && (
				<label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
					<input
						type="checkbox"
						className="checkbox checkbox-warning checkbox-sm"
						checked={reviewed}
						onChange={(e) => onReviewedChange(e.target.checked)}
					/>
					It's correct
				</label>
			)}

			<p className="border-t border-hairline pt-4 text-sm text-base-content/70">
				Scan missed an item?{" "}
				<button
					type="button"
					className="text-link focus-ring font-medium"
					onClick={onAddItem}
				>
					Add item
				</button>
			</p>
		</div>
	);
}
