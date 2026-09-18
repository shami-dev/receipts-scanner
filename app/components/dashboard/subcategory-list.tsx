import { useEffect, useId, useState } from "react";
import { Link, useFetcher } from "react-router";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { CaretDownIcon, CaretRightIcon } from "~/components/icons";
import { SubcategoryImage } from "~/components/subcategory-image";
import { formatCurrency } from "~/lib/format";
import type { DashboardPeriod } from "~/lib/receipts-link";
import { receiptsHrefForProductType } from "~/lib/receipts-link";
import type { SubcategoryRow } from "~/lib/subcategory-breakdown";
import type { SubcategoryItem } from "~/lib/subcategory-items";
import {
	type SubcategoryItemsResponse,
	subcategoryItemsUrl,
} from "~/lib/subcategory-items";

/** What a row knows about its own products. */
interface RowExpansion {
	status: "loading" | "ready" | "error";
	items: SubcategoryItem[];
}

interface SubcategoryListProps {
	/** Ranked by spend — `buildSubcategoryBreakdown` guarantees it. */
	rows: SubcategoryRow[];
	/** How many rows to show before the "Show all N" toggle. */
	cap: number;
	/** The dashboard's selected period — carried through to a product's `/receipts` link. */
	period: DashboardPeriod;
	/** The period's bounds, passed to `resources/subcategory-items` for each visible row. */
	fromIso: string;
	toIso: string;
	/**
	 * Items already known for some rows, keyed by subcategory id — the
	 * dashboard loader's SSR preload of its unfiltered top rows in real usage,
	 * or (in the `/dev/flow-c` gallery, which has no session to call
	 * `resources/subcategory-items` as) a complete stand-in covering every row
	 * in the demo. A row whose id isn't a key here fetches for itself.
	 */
	preloadedItems: Record<string, SubcategoryItem[]>;
}

/** Products listed inside an expanded row before the tail is summarised. */
const ITEM_CAP = 8;

/**
 * "By subcategory" — the period's subcategories ranked by spend, each row
 * expandable into the products behind it.
 *
 * The expansion is the only thing on the dashboard that drills. Everything
 * else the page shows is a whole; this is the one place a reader can ask "what
 * *is* that €71.60 of cheese", and the answer arrives in place rather than on
 * another screen, so the ranking it came from stays on the page beside it.
 *
 * Bars are **max-relative**: the widest row fills the track. Share-of-total
 * would be technically available — the share is printed on every row — but
 * with sixty subcategories under one period the largest is a tenth of it, so
 * every bar would be a stub and the form would encode nothing. The number
 * carries the share; the bar carries the ranking.
 *
 * Every visible row has its products ready or loading the moment it mounts —
 * either from `preloadedItems` (shipped with the page) or from its own
 * fetcher (`SubcategoryListRow`) — rather than waiting for a click, so opening
 * one is instant. Every row also keeps its own open/closed state, so opening
 * a second row does not close the first. `cap`/"Show all" governs which rows
 * exist at all — a row that isn't rendered yet fetches nothing.
 */
export function SubcategoryList({
	rows,
	cap,
	period,
	fromIso,
	toIso,
	preloadedItems,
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
				{visible.map((row) => (
					<SubcategoryListRow
						key={row.id}
						row={row}
						maxCents={maxCents}
						regionId={`${instance}-${row.id}`}
						period={period}
						fromIso={fromIso}
						toIso={toIso}
						preloadedItems={preloadedItems}
					/>
				))}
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

/**
 * One subcategory row: its own open/closed state and its own fetcher, so a
 * reader can have several open at once and none of them wait on a click to
 * start loading.
 */
function SubcategoryListRow({
	row,
	maxCents,
	regionId,
	period,
	fromIso,
	toIso,
	preloadedItems,
}: {
	row: SubcategoryRow;
	maxCents: number;
	regionId: string;
	period: DashboardPeriod;
	fromIso: string;
	toIso: string;
	preloadedItems: Record<string, SubcategoryItem[]>;
}) {
	const [open, setOpen] = useState(false);
	const fetcher = useFetcher<SubcategoryItemsResponse | { error: string }>();
	const Caret = open ? CaretDownIcon : CaretRightIcon;
	const preloaded = preloadedItems[row.id];

	// Fired once the row mounts (and again if the period it's asking about
	// moves under it) rather than on click, so an already-visible row never
	// makes the reader wait to expand it. Skipped when the caller already
	// shipped this row's items — the common case for the initially-visible
	// rows, preloaded server-side by the dashboard loader.
	useEffect(() => {
		if (preloaded !== undefined) return;
		fetcher.load(subcategoryItemsUrl(row.id, fromIso, toIso));
	}, [row.id, fromIso, toIso, preloaded, fetcher.load]);

	const expansion: RowExpansion =
		preloaded !== undefined
			? { status: "ready", items: preloaded }
			: resolveExpansion(fetcher.data);

	function retry() {
		fetcher.load(subcategoryItemsUrl(row.id, fromIso, toIso));
	}

	return (
		<li className="border-hairline-soft border-b last:border-b-0">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={regionId}
				onClick={() => setOpen((v) => !v)}
				// A grid, not a flex row, so every row's bar starts at one x.
				// The name and the bar share the flexible room 1fr : 0.8fr,
				// the bar never under 4rem: a fixed 15rem name column left
				// the bar 0px wide in a half-width panel at `lg`, and a fully
				// flexible name piled a wide panel's slack up between a short
				// name ("Eggs") and its bar.
				//
				// `py-2` around the 44px label column (a 20px name line,
				// `gap-1`, the 20px tag) makes the row 60px — on the grid.
				className="focus-ring-inset grid w-full grid-cols-[1.75rem_minmax(0,1fr)_5rem_3rem_1rem] items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-wash sm:grid-cols-[1.75rem_minmax(0,1fr)_minmax(4rem,0.8fr)_5rem_3rem_1rem] cursor-pointer"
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
					<MetricBar fraction={maxCents > 0 ? row.totalCents / maxCents : 0} />
				</span>
				<span className="text-right font-mono text-sm tabular-nums">
					{formatCurrency(row.totalCents)}
				</span>
				<span className="text-right font-mono text-base-content/70 text-sm tabular-nums">
					{row.sharePercent.toFixed(1)}%
				</span>
				<Caret aria-hidden="true" className="h-4 w-4 text-base-content/70" />
			</button>
			{open && (
				<div
					id={regionId}
					// Polite rather than silent: an expansion still loading when
					// opened (the preload hasn't resolved yet) updates in place
					// with no focus move to announce it.
					aria-live="polite"
					// `pl-14` is the row's `px-4` + the 28px glyph column + its
					// `gap-3`, so the products start under the row's name.
					className="border-hairline-soft border-t bg-wash py-3 pr-4 pl-14"
				>
					<ItemList expansion={expansion} period={period} onRetry={retry} />
				</div>
			)}
		</li>
	);
}

function resolveExpansion(
	data: SubcategoryItemsResponse | { error: string } | undefined,
): RowExpansion {
	if (data === undefined) return { status: "loading", items: [] };
	if ("items" in data) return { status: "ready", items: data.items };
	return { status: "error", items: [] };
}

/** The open row's products, or whatever stands in for them for now. */
function ItemList({
	expansion,
	period,
	onRetry,
}: {
	expansion: RowExpansion;
	period: DashboardPeriod;
	/** The row's products load on mount, not on open, so a failed load needs
	 *  its own retry — closing and reopening the row doesn't fetch again. */
	onRetry: () => void;
}) {
	if (expansion.status === "loading") {
		return (
			<p className="text-base-content/70 text-sm">Loading what's in here…</p>
		);
	}
	if (expansion.status === "error") {
		return (
			<p className="text-error text-sm">
				Could not load these items.{" "}
				<button
					type="button"
					onClick={onRetry}
					className="cursor-pointer underline"
				>
					Try again
				</button>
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
				<li key={item.id} className="flex items-baseline gap-3 text-sm">
					<span className="min-w-0 flex-1 truncate">{item.name}</span>
					{/* Only the figure is the link — a whole-row link over a
					 * product's name and count read as clickable everywhere,
					 * for a drill-down whose destination is the same regardless
					 * of which part of the row sent you there. */}
					<Link
						to={receiptsHrefForProductType(item.id, period)}
						className="focus-ring shrink-0 rounded-field font-mono tabular-nums hover:underline"
					>
						{formatCurrency(item.totalCents)}
					</Link>
					<span className="w-10 shrink-0 text-right font-mono text-base-content/70 tabular-nums">
						×{item.purchaseCount}
					</span>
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
