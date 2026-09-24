import { CheckIcon } from "~/components/icons";
import { Badge } from "~/components/ui/badge";
import { formatCurrency } from "~/lib/format";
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

interface ReviewTotalsFooterProps {
	/** Net line total, in cents — `reconcileDraft`'s `linesTotalCents`. */
	linesTotalCents: number;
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
	/** Append a blank line and scroll it into view. Offered only when a line looks missing. */
	onAddMissingLine: () => void;
	/**
	 * "It's correct" ticked or unticked for the current gap — session-only,
	 * nothing is persisted. The caller keys it on the gap, so any edit that
	 * moves the gap unticks it.
	 */
	onReviewedChange: (reviewed: boolean) => void;
	onAddItem: () => void;
}

/**
 * The Items panel's footer, laid out like the bottom of a receipt: the lines'
 * sum, anything removed this session, then Total paid under a dashed rule,
 * with the verdict badge beside it. A gap adds an "It's correct" checkbox —
 * styled and behaving like the item rows' "I reviewed", a toggle, so
 * unticking brings the warning back — and "Add a missing line" while the
 * lines come up short and it is unticked. Neither blocks Save. "Add item"
 * closes the footer for any line the scan missed.
 *
 * The sums are not a live region: they change on every keystroke in a price
 * or the total, and announcing each one would be noise. A visually hidden
 * `<output>` speaks only when a gap appears, as the banner it replaces did
 * on mounting.
 */
export function ReviewTotalsFooter({
	linesTotalCents,
	totalPaidCents,
	excludedCents,
	currency,
	status,
	onAddMissingLine,
	onReviewedChange,
	onAddItem,
}: ReviewTotalsFooterProps) {
	const money = (cents: number) => formatCurrency(cents, currency);
	const hasGap = status.kind === "gap";
	const reviewed = status.kind === "dismissed";
	const lineLooksMissing = hasGap && status.gapCents > 0;

	return (
		<div className="flex flex-col gap-4">
			<dl className="flex flex-col gap-2 text-sm">
				<div className="flex items-baseline justify-between gap-4">
					<dt className="text-base-content/70">Items</dt>
					<dd className="font-mono">{money(linesTotalCents)}</dd>
				</div>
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
			<output className="sr-only">
				{hasGap ? "Items don't match the total" : ""}
			</output>

			{/* Checkbox first so it stays put when "Add a missing line"
			    drops out on ticking. `checkbox-warning` carries the badge's
			    amber, as the item rows' `checkbox-info` carries theirs. */}
			{(hasGap || reviewed) && (
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					<label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
						<input
							type="checkbox"
							className="checkbox checkbox-warning checkbox-sm"
							checked={reviewed}
							onChange={(e) => onReviewedChange(e.target.checked)}
						/>
						It's correct
					</label>
					{lineLooksMissing && (
						<button
							type="button"
							className="btn btn-outline btn-sm"
							onClick={onAddMissingLine}
						>
							Add a missing line
						</button>
					)}
				</div>
			)}

			<p className="border-t border-hairline pt-4 text-sm text-base-content/70">
				Scan missed an item?{" "}
				<button
					id="add-item"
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
