import { PanelCard, PanelEmpty } from "~/components/dashboard/panel-card";
import { PeriodComparisonChart } from "~/components/dashboard/period-comparison-chart";
import type { PeriodComparison } from "~/lib/period-comparison";

/**
 * "Monthly spending" — the selected period set against its equivalent span, so
 * a part-month is never drawn beside a whole one. Every preset gets the same
 * two columns and a strip saying what the difference is measured against; where
 * there is nothing to compare with (All time, a comparison span with no
 * receipts) it draws the period alone and says why. See
 * `~/lib/period-comparison` for what each preset is compared with. A period
 * with no receipts at all says so.
 *
 * Shared by the route and the `/dev/flow-c` gallery.
 */
export function MonthlySpendingPanel({
	comparison,
	className,
}: {
	comparison: PeriodComparison | null;
	className?: string;
}) {
	return (
		<PanelCard className={className} title="Monthly spending">
			{comparison ? (
				<PeriodComparisonChart comparison={comparison} />
			) : (
				<PanelEmpty>No receipts were saved in this period.</PanelEmpty>
			)}
		</PanelCard>
	);
}
