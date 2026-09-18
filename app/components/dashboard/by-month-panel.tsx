import { useState } from "react";
import { Link } from "react-router";
import { ColumnChart } from "~/components/dashboard/column-chart";
import { PanelCard, PanelEmpty } from "~/components/dashboard/panel-card";
import type {
	MonthlyTrend,
	TrendBucketSlot,
	TrendSlot,
} from "~/lib/monthly-trend";

/** A bucket slot with a confirmed, non-null `receiptsHref`. */
type LinkableSlot = TrendBucketSlot & { receiptsHref: string };

/** A bucket with receipts to link to, or `null` — a gap or an empty bucket links nowhere. */
function linkableOf(slot: TrendSlot | undefined): LinkableSlot | null {
	return slot?.kind === "bucket" && slot.receiptsHref
		? (slot as LinkableSlot)
		: null;
}

/** The most recent bucket with receipts to link to — the link's resting state. */
export function latestLinkableSlot(slots: TrendSlot[]): LinkableSlot | null {
	for (let i = slots.length - 1; i >= 0; i--) {
		const linkable = linkableOf(slots[i]);
		if (linkable) return linkable;
	}
	return null;
}

/**
 * "By month" — the months up to the end of the selected period, or quarters
 * when that runs past two years, with the period as a band inside them. There
 * is no table toggle and no hover tooltip: each column prints its own figure
 * above the bar, always visible.
 *
 * A column doesn't navigate on its own — clicking or tab-focusing it picks up
 * the link below the chart instead, which stays on that month until another
 * column is chosen, resting on the latest month with receipts when nothing
 * has been chosen yet.
 *
 * Shared by the route and the `/dev/flow-c` gallery, so the meta line, the
 * chart's accessible name and the empty copy come from one place: the trend.
 *
 * The average excludes the in-progress month or quarter — it hasn't closed,
 * so folding it in would understate it against a full period. That's easy to
 * misread as the average simply ignoring the period you're looking at, so
 * whenever the window's last slot is still open, a short "(excl. Sep)"
 * qualifier rides along on the same line, in the bottom-right corner.
 */
export function ByMonthPanel({
	trend,
	className,
}: {
	trend: MonthlyTrend;
	className?: string;
}) {
	const [activeId, setActiveId] = useState<string | null>(null);
	const linkable = activeId
		? linkableOf(trend.slots.find((slot) => slot.id === activeId))
		: latestLinkableSlot(trend.slots);
	const lastSlot = trend.slots.at(-1);
	const openBucket =
		lastSlot?.kind === "bucket" && lastSlot.inProgress ? lastSlot : null;

	return (
		<PanelCard
			className={className}
			title="By month"
			meta={
				trend.show && (
					<span className="text-base-content/70 text-xs">{trend.metaText}</span>
				)
			}
		>
			{trend.show ? (
				<div className="px-4 py-5">
					<ColumnChart
						slots={trend.slots}
						ticks={trend.ticks}
						average={trend.average}
						band={trend.band}
						label={trend.chartLabel}
						onActiveSlotChange={setActiveId}
					/>
					<div className="mt-3 flex items-start justify-between gap-3">
						<div className="h-5">
							{linkable && (
								<Link
									to={linkable.receiptsHref}
									className="focus-ring text-base-content/70 text-xs underline decoration-hairline underline-offset-2 hover:decoration-current"
								>
									See {linkable.receiptCount}{" "}
									{linkable.receiptCount === 1 ? "receipt" : "receipts"} from{" "}
									{linkable.monthLabel}
								</Link>
							)}
						</div>
						{trend.average && (
							<p className="shrink-0 text-right text-xs">
								<span className="text-base-content/80">
									{trend.average.label}
								</span>
								{openBucket && (
									<span className="text-base-content/50">
										{" "}
										(excl. {openBucket.monthLabel.slice(0, 3)})
									</span>
								)}
							</p>
						)}
					</div>
				</div>
			) : (
				<PanelEmpty>{trend.emptyText}</PanelEmpty>
			)}
		</PanelCard>
	);
}
