import { MonthlyColumnsChart } from "~/components/dashboard/monthly-columns-chart";
import { PanelCard, PanelEmpty } from "~/components/dashboard/panel-card";
import { PeriodComparisonChart } from "~/components/dashboard/period-comparison-chart";
import type { MonthlySpending } from "~/lib/period-comparison";

/**
 * "Monthly spending" — for most presets, the selected period set against its
 * equivalent span, so a part-month is never drawn beside a whole one. Every
 * such preset gets the same two columns and a strip saying what the
 * difference is measured against; where there is nothing to compare with (All
 * time, a comparison span with no receipts) it draws the period alone and says
 * why. See `~/lib/period-comparison` for what each preset is compared with.
 *
 * Last 6 months draws one column per calendar month instead
 * (`buildMonthlyColumns`). A period with no receipts at all says so.
 *
 * Shared by the route and the `/dev/flow-c` gallery.
 */
export function MonthlySpendingPanel({
	spending,
	className,
}: {
	spending: MonthlySpending | null;
	className?: string;
}) {
	return (
		<PanelCard className={className} title="Monthly spending">
			{spending === null ? (
				<PanelEmpty>No receipts in this period.</PanelEmpty>
			) : spending.kind === "months" ? (
				<MonthlyColumnsChart months={spending} />
			) : (
				<PeriodComparisonChart comparison={spending} />
			)}
		</PanelCard>
	);
}
