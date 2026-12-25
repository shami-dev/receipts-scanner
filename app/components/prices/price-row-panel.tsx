import { PanelCard } from "~/components/dashboard/panel-card";
import { CaretDownIcon } from "~/components/icons";
import { describeCount } from "~/lib/format";
import type { PriceCard, PriceRowGroup } from "~/lib/price-history-cards";
import { PriceDetails } from "./price-history-card";

/**
 * One product as a row that opens into its chart. A native `<details>`, so it
 * opens by keyboard and before the page's script has loaded, and the
 * browser's own find-in-page can reach what's inside.
 *
 * Rows sit flush with the panel's edge, so the focus ring is drawn inside the
 * row, and the last row follows the panel's round corners.
 */
function PriceRow({ card }: { card: PriceCard }) {
	const { priceBySize } = card;
	return (
		<li className="group/row border-hairline border-t">
			<details className="group/details">
				<summary className="focus-ring-inset flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors hover:bg-wash group-last/row:rounded-b-box [&::-webkit-details-marker]:hidden">
					<span className="min-w-0 flex-1">
						<span className="wrap-anywhere block font-medium text-sm leading-5">
							{card.title}
						</span>
						{card.printedName && (
							<span className="wrap-anywhere block text-base-content/70 text-xs">
								{card.printedName}
							</span>
						)}
					</span>
					<span className="shrink-0 text-right">
						<span className="block font-medium font-mono text-sm tabular-nums leading-5">
							{card.priceText}
						</span>
						<span className="block text-base-content/70 text-xs">
							{card.unitLabel}
						</span>
						{card.offers === "always" && (
							<span className="block text-base-content/70 text-xs">
								Offer price only
							</span>
						)}
						{priceBySize && (
							<span className="block text-base-content/70 text-xs">
								{priceBySize.priceText} {priceBySize.unitText}
							</span>
						)}
					</span>
					<span className="flex h-5 shrink-0 items-center">
						<Caret className="group-open/details:rotate-180" />
					</span>
				</summary>
				<div className="px-4 pb-4">
					<PriceDetails card={card} />
					<p className="mt-4 text-base-content/70 text-sm">{card.footer}</p>
				</div>
			</details>
		</li>
	);
}

/** The arrow on whatever opens; the caller turns it, since each has its own `group`. */
export function Caret({ className }: { className: string }) {
	return (
		<CaretDownIcon
			aria-hidden="true"
			className={`h-4 w-4 text-base-content/70 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${className}`}
		/>
	);
}

/**
 * A group whose products have no change to lead with — see `PricesPage`. A
 * row each rather than a card, so the page stays short however many there are.
 *
 * `collapsed` starts it as its header alone, which opens into the rows: a
 * `<details>` for the same reasons as `PriceRow`.
 */
export function PriceRowPanel({
	group,
	collapsed = false,
}: {
	group: PriceRowGroup;
	collapsed?: boolean;
}) {
	// Spans, not blocks: a `<summary>` can't hold a `<div>` or a `<p>`.
	const heading = (
		<>
			<span className="flex items-baseline justify-between gap-4">
				<h2 className="font-medium text-base">{group.title}</h2>
				<span className="shrink-0 text-base-content/70 text-sm">
					{describeCount(group.cards.length, "product")}
				</span>
			</span>
			<span className="block text-pretty text-base-content/70 text-sm">
				{group.note}
			</span>
		</>
	);
	const rows = (
		<ul>
			{group.cards.map((card) => (
				<PriceRow key={`${card.productId}:${card.unitLabel}`} card={card} />
			))}
		</ul>
	);
	if (collapsed) {
		return (
			<PanelCard>
				<details className="group/panel">
					<summary className="focus-ring-inset flex cursor-pointer list-none items-start gap-3 rounded-box px-4 py-3 transition-colors hover:bg-wash group-open/panel:rounded-b-none [&::-webkit-details-marker]:hidden">
						<span className="min-w-0 flex-1">{heading}</span>
						<span className="flex h-6 shrink-0 items-center">
							<Caret className="group-open/panel:rotate-180" />
						</span>
					</summary>
					{rows}
				</details>
			</PanelCard>
		);
	}
	return (
		<PanelCard>
			<header className="px-4 py-3">{heading}</header>
			{rows}
		</PanelCard>
	);
}
