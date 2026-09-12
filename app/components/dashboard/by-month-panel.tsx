import { ColumnChart } from "~/components/dashboard/column-chart";
import { PanelCard, PanelEmpty } from "~/components/dashboard/panel-card";
import type { MonthlyTrend } from "~/lib/monthly-trend";

/**
 * "By month" — the months up to the end of the selected period, or quarters
 * when that runs past two years, with the period as a band inside them. There
 * is no table toggle: each column's tooltip is reachable by keyboard focus and
 * read as list text, so the figures do not hide behind a hover.
 *
 * Shared by the route and the `/dev/flow-c` gallery, so the meta line, the
 * chart's accessible name and the empty copy come from one place: the trend.
 */
export function ByMonthPanel({ trend }: { trend: MonthlyTrend }) {
	return (
		<PanelCard
			title="By month"
			meta={
				trend.show && (
					<span className="text-base-content/70 text-xs">{trend.metaText}</span>
				)
			}
		>
			{trend.show ? (
				<div className="px-5 py-5">
					<ColumnChart
						slots={trend.slots}
						ticks={trend.ticks}
						average={trend.average}
						band={trend.band}
						label={trend.chartLabel}
					/>
				</div>
			) : (
				<PanelEmpty>{trend.emptyText}</PanelEmpty>
			)}
		</PanelCard>
	);
}
