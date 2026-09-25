import { PanelCard } from "~/components/dashboard/panel-card";
import { ArrowDownIcon, ArrowUpIcon, EqualsIcon } from "~/components/icons";
import type { PriceCard, PriceMonth } from "~/lib/price-history-cards";
import { Marker, PriceHistoryChart } from "./price-history-chart";

function ChangeMeta({ change }: { change: NonNullable<PriceCard["change"]> }) {
	const Icon = { up: ArrowUpIcon, down: ArrowDownIcon, same: EqualsIcon }[
		change.direction
	];
	const words = { up: "Up", down: "Down", same: "No change," }[
		change.direction
	];
	return (
		<span className="flex items-center gap-1 font-medium text-sm tabular-nums">
			<Icon aria-hidden className="h-4 w-4" />
			<span className="sr-only">{words} </span>
			{change.text}
		</span>
	);
}

/**
 * The legend under the chart. From `sm` a single store is already named by
 * its direct label, so its entry is phone-only; several stores always get a
 * legend, beside their direct labels, so no line is identified by colour or
 * position alone.
 */
function Legend({ card }: { card: PriceCard }) {
	const storesEverywhere = card.series.length > 1;
	const showOnDesktop =
		storesEverywhere || card.hasOfferOnly || card.hiddenStoreCount > 0;
	return (
		<ul
			className={`mt-4 flex-wrap items-center gap-x-4 gap-y-1 text-base-content/80 text-xs ${
				showOnDesktop ? "flex" : "flex sm:hidden"
			}`}
		>
			{card.series.map((series) => (
				<li
					key={series.storeName}
					className={`items-center gap-2 ${storesEverywhere ? "flex" : "flex sm:hidden"}`}
				>
					<Marker marker={series.marker} headline={series.headline} />
					{series.storeName}
				</li>
			))}
			{card.hasOfferOnly && (
				<li className="flex items-center gap-2">
					<Marker marker="circle" headline={false} hollow />
					Offer price only
				</li>
			)}
			{card.hiddenStoreCount > 0 && (
				<li className="text-base-content/70">
					{card.hiddenStoreCount === 1
						? "1 more shop not shown"
						: `${card.hiddenStoreCount} more shops not shown`}
				</li>
			)}
		</ul>
	);
}

/** Every plotted figure as a table, for a screen reader — the chart itself is decoration to one. */
function PriceTable({
	card,
	months,
}: {
	card: PriceCard;
	months: PriceMonth[];
}) {
	return (
		// `sr-only` on the `<table>` itself doesn't clip it — a table ignores the
		// 1px box — so its rows pushed the page wider. The wrapper clips instead.
		<div className="sr-only">
			<table>
				<caption>
					{card.title}, price {card.unitLabel} by month
				</caption>
				<thead>
					<tr>
						<th scope="col">Month</th>
						{card.series.map((series) => (
							<th key={series.storeName} scope="col">
								{series.storeName}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{card.tooltips.map((tooltip) => (
						<tr key={tooltip.monthIndex}>
							<th scope="row">{months[tooltip.monthIndex].longLabel}</th>
							{card.series.map((series) => {
								const row = tooltip.rows.find(
									(r) => r.storeName === series.storeName,
								);
								return (
									<td key={series.storeName}>
										{row
											? [row.valueText, ...row.details].join(", ")
											: "Not bought"}
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export function PriceHistoryCard({
	card,
	months,
}: {
	card: PriceCard;
	months: PriceMonth[];
}) {
	return (
		<PanelCard
			title={card.title}
			meta={card.change && <ChangeMeta change={card.change} />}
			footer={<p className="text-base-content/70 text-sm">{card.footer}</p>}
		>
			<div className="flex-1 px-4 py-4">
				<p className="flex items-baseline gap-2">
					<span className="font-mono font-semibold text-2xl tabular-nums">
						{card.priceText}
					</span>
					<span className="text-base-content/70 text-sm">{card.unitLabel}</span>
				</p>
				<p className="mt-1 text-pretty text-base-content/70 text-sm">
					{card.sentence}
				</p>
				<div className="mt-6">
					<PriceHistoryChart card={card} months={months} />
				</div>
				<Legend card={card} />
				<PriceTable card={card} months={months} />
			</div>
		</PanelCard>
	);
}
