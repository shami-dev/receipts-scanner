import { useId, useState } from "react";
import { Link } from "react-router";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { CaretDownIcon, CaretRightIcon } from "~/components/icons";
import { SubcategoryImage } from "~/components/subcategory-image";
import { formatCurrency } from "~/lib/format";
import type { DashboardPeriod } from "~/lib/receipts-link";
import { receiptsHrefForProductType } from "~/lib/receipts-link";
import type { SubcategoryRow } from "~/lib/subcategory-breakdown";
import type { SubcategoryItem } from "~/lib/subcategory-items";

/** What the panel knows about the one row that is currently open. */
export interface SubcategoryExpansion {
	id: string;
	status: "loading" | "ready" | "error";
	items: SubcategoryItem[];
}

interface SubcategoryListProps {
	/** Ranked by spend — `buildSubcategoryBreakdown` guarantees it. */
	rows: SubcategoryRow[];
	/** How many rows to show before the "Show all N" toggle. */
	cap: number;
	/** The open row's products, or `null` when nothing is open. */
	expansion: SubcategoryExpansion | null;
	onToggle: (id: string) => void;
	/** The dashboard's selected period — carried through to a product's `/receipts` link. */
	period: DashboardPeriod;
}

/** Products listed inside an expanded row before the tail is summarised. */
const ITEM_CAP = 8;

/**
 * "By subcategory" — the period's subcategories ranked by spend, each row
 * expandable into the products behind it.
 *
 * The expansion is the only thing on the dashboard that drills. Everything
 * else the page shows is a whole; this is the one place a reader can ask "what
 * *is* that €71,60 of cheese", and the answer arrives in place rather than on
 * another screen, so the ranking it came from stays on the page beside it.
 *
 * Bars are **max-relative**: the widest row fills the track. Share-of-total
 * would be technically available — the share is printed on every row — but
 * with sixty subcategories under one period the largest is a tenth of it, so
 * every bar would be a stub and the form would encode nothing. The number
 * carries the share; the bar carries the ranking.
 *
 * One row is open at a time. The products are fetched, not preloaded, so the
 * open row owns a loading state (`expansion.status`) that the list has to
 * render — see `resources/subcategory-items`.
 */
export function SubcategoryList({
	rows,
	cap,
	expansion,
	onToggle,
	period,
}: SubcategoryListProps) {
	const [showAll, setShowAll] = useState(false);
	const instance = useId();

	const maxCents = Math.max(...rows.map((row) => row.totalCents), 0);
	const visible = showAll ? rows : rows.slice(0, cap);
	const hidden = rows.length - cap;

	return (
		<div className="flex flex-col">
			{/* With every row showing, the list scrolls inside its panel from
			 * `lg`. The grid stretches a row to its taller panel, so sixty rows
			 * here would otherwise stretch By category beside it to match. The
			 * cap's seven rows fit, and the eighth's top edge peeks in as the
			 * cue that there is more. */}
			<ul
				className={`flex flex-col ${showAll ? "lg:max-h-108 lg:overflow-y-auto" : ""}`}
			>
				{visible.map((row) => {
					const open = expansion?.id === row.id;
					const regionId = `${instance}-${row.id}`;
					const Caret = open ? CaretDownIcon : CaretRightIcon;

					return (
						<li
							key={row.id}
							className="border-hairline-soft border-b last:border-b-0"
						>
							<button
								type="button"
								aria-expanded={open}
								aria-controls={regionId}
								onClick={() => onToggle(row.id)}
								// A grid, not a flex row, so every row's bar starts at one x.
								// The name and the bar share the flexible room 1fr : 0.8fr,
								// the bar never under 4rem: a fixed 15rem name column left
								// the bar 0px wide in a half-width panel at `lg`, and a fully
								// flexible name piled a wide panel's slack up between a short
								// name ("Eggs") and its bar.
								//
								// `py-2` around the 44px label column (a 20px name line,
								// `gap-1`, the 20px tag) makes the row 60px — on the grid.
								className="focus-ring-inset grid w-full grid-cols-[1.75rem_minmax(0,1fr)_5rem_3rem_1rem] items-center gap-3 px-5 py-2 text-left transition-colors hover:bg-wash sm:grid-cols-[1.75rem_minmax(0,1fr)_minmax(4rem,0.8fr)_5rem_3rem_1rem] cursor-pointer"
							>
								{/* Reserves the glyph column whether or not there is a
								 * glyph: `SubcategoryImage` renders nothing for a name it
								 * cannot place, and an unreserved column would step that
								 * row's text left out of line with every other row. */}
								<span className="flex size-7 items-center justify-center">
									<SubcategoryImage
										subcategory={row.name}
										categoryId={row.glyphCategoryId}
										size={28}
									/>
								</span>
								<span className="flex min-w-0 flex-col items-start gap-1">
									<span className="max-w-full truncate text-base leading-5">
										{row.name}
									</span>
									{/* A 20px line box (`h-5 leading-5`) rather than vertical
									 * padding, so the chip's height is a grid step whatever the
									 * font's metrics — and one line, truncated: in a half-width
									 * panel "Fruit & Vegetables" is wider than the name column. */}
									<span className="inline-block h-5 max-w-full truncate rounded-field bg-track px-2 text-base-content/80 text-xs leading-5">
										{row.categoryLabel}
									</span>
								</span>
								{/* Dropped below sm — where it would be shorter than the gap
								 * between the two figures it sits between. It runs right up
								 * to the amount, so the figures stay next to the bar they
								 * belong to instead of across a gutter. */}
								<span className="hidden sm:block">
									<MetricBar
										fraction={maxCents > 0 ? row.totalCents / maxCents : 0}
									/>
								</span>
								<span className="text-right font-mono text-sm tabular-nums">
									{formatCurrency(row.totalCents)}
								</span>
								<span className="text-right font-mono text-base-content/70 text-sm tabular-nums">
									{row.sharePercent.toFixed(1)}%
								</span>
								<Caret
									aria-hidden="true"
									className="h-4 w-4 text-base-content/70"
								/>
							</button>
							{open && expansion !== null && (
								<div
									id={regionId}
									// Polite rather than silent: the products arrive over the
									// network, after the click that asked for them, with no
									// focus move to announce them.
									aria-live="polite"
									// `pl-15` is the row's `px-5` + the 28px glyph column + its
									// `gap-3`, so the products start under the row's name.
									className="border-hairline-soft border-t bg-wash py-3 pr-5 pl-15"
								>
									<ItemList expansion={expansion} period={period} />
								</div>
							)}
						</li>
					);
				})}
			</ul>
			{hidden > 0 && (
				<button
					type="button"
					// `mx-2` + the button's own 12px padding puts its label on the
					// rows' 20px inset.
					className="btn btn-ghost btn-sm mx-2 my-2 self-start"
					aria-expanded={showAll}
					onClick={() => setShowAll((v) => !v)}
				>
					{showAll ? "Show fewer" : `Show all ${rows.length} subcategories`}
				</button>
			)}
		</div>
	);
}

/** The open row's products, or whatever stands in for them for now. */
function ItemList({
	expansion,
	period,
}: {
	expansion: SubcategoryExpansion;
	period: DashboardPeriod;
}) {
	if (expansion.status === "loading") {
		return (
			<p className="text-base-content/70 text-sm">Loading what's in here…</p>
		);
	}
	if (expansion.status === "error") {
		return (
			<p className="text-error text-sm">
				Could not load these items. Close the row and try again.
			</p>
		);
	}
	if (expansion.items.length === 0) {
		return (
			<p className="text-base-content/70 text-sm">
				No individual products on record for this subcategory.
			</p>
		);
	}

	const shown = expansion.items.slice(0, ITEM_CAP);
	const rest = expansion.items.length - shown.length;

	return (
		<ul className="flex flex-col gap-2">
			{shown.map((item) => (
				<li key={item.id}>
					<Link
						to={receiptsHrefForProductType(item.id, period)}
						className="focus-ring flex items-baseline gap-3 rounded-field text-sm hover:underline"
					>
						<span className="min-w-0 flex-1 truncate">{item.name}</span>
						<span className="shrink-0 font-mono tabular-nums">
							{formatCurrency(item.totalCents)}
						</span>
						<span className="w-10 shrink-0 text-right font-mono text-base-content/70 tabular-nums">
							×{item.purchaseCount}
						</span>
					</Link>
				</li>
			))}
			{rest > 0 && (
				<li className="text-base-content/70 text-xs">
					+{rest} more {rest === 1 ? "product" : "products"}, smaller than these
				</li>
			)}
		</ul>
	);
}
