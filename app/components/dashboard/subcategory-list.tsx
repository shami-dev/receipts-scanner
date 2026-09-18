import { useEffect, useId, useState } from "react";
import { Link, useFetcher } from "react-router";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { CaretDownIcon, CaretRightIcon } from "~/components/icons";
import { SubcategoryImage } from "~/components/subcategory-image";
import { CATEGORY_COLOR_VAR, UNCATEGORISED } from "~/lib/category-visuals";
import { formatCurrency, formatShareLabel } from "~/lib/format";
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
				className={`flex flex-col gap-1 ${showAll ? "lg:max-h-80 lg:overflow-y-auto" : ""}`}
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
					// `mx-2` matches the rows' own `p-2` left edge.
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
		<li>
			{/* Phone row: name and caret on one line, amount + share on the
			 * next ("45% of total") — there is no room for the bar or a
			 * separate share column at this width, and two figures side by
			 * side would read as unrelated numbers rather than "this much,
			 * that share". "of total" (not the category) because the share
			 * is against the whole period, the same denominator the desktop
			 * row and By category use — several subcategories in one
			 * category legitimately sum to less than 100%. */}
			<button
				type="button"
				aria-expanded={open}
				aria-controls={regionId}
				onClick={() => setOpen((v) => !v)}
				// `p-2`, `gap-1` between rows — the same row spacing as By
				// category, rather than the hairline-divided list this used
				// to be.
				className={`focus-ring-inset flex w-full items-center gap-3 rounded-field p-2 text-left transition-colors hover:bg-wash sm:hidden cursor-pointer ${open ? "bg-wash" : ""}`}
			>
				<SubcategoryImage
					subcategory={row.name}
					categoryId={row.glyphCategoryId}
					size={24}
				/>
				<span className="flex min-w-0 flex-1 flex-col gap-0.5">
					<span className="truncate text-sm leading-5">{row.name}</span>
					<span className="truncate text-base-content/70 text-sm leading-5">
						{formatCurrency(row.totalCents)} ·{" "}
						{formatShareLabel(row.sharePercent)} of total
					</span>
				</span>
				<Caret
					aria-hidden="true"
					className="h-4 w-4 shrink-0 text-base-content/70"
				/>
			</button>
			{/* Desktop/tablet row: glyph, name, bar, amount and share each
			 * their own column — `p-2`/`gap-1` between rows, the same
			 * spacing By category uses, rather than the hairline-divided
			 * list this used to be. */}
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
				className={`focus-ring-inset hidden w-full items-center gap-3 rounded-field p-2 text-left transition-colors hover:bg-wash sm:grid sm:grid-cols-[1.5rem_minmax(0,1fr)_minmax(4rem,0.8fr)_5rem_3rem_1rem] cursor-pointer ${open ? "bg-wash" : ""}`}
			>
				{/* The glyph column is a fixed grid track, not a sized
				 * wrapper, so it stays reserved even when `SubcategoryImage`
				 * renders nothing for a name it cannot place — an unreserved
				 * column would step that row's text left out of line with
				 * every other row. */}
				<SubcategoryImage
					subcategory={row.name}
					categoryId={row.glyphCategoryId}
					size={24}
				/>
				<span className="min-w-0 truncate text-base leading-5">
					{row.name}
				</span>
				<MetricBar
					fraction={maxCents > 0 ? row.totalCents / maxCents : 0}
					colorVar={
						row.glyphCategoryId
							? CATEGORY_COLOR_VAR[row.glyphCategoryId]
							: UNCATEGORISED.colorVar
					}
				/>
				<span className="text-right font-mono text-sm tabular-nums">
					{formatCurrency(row.totalCents)}
				</span>
				<span className="text-right font-mono text-base-content/70 text-sm tabular-nums">
					{formatShareLabel(row.sharePercent)}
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
					// `pl-11` is the row's `p-2` + the 24px glyph column + its
					// `gap-3`, so the products start under the row's name.
					className="rounded-field bg-wash py-3 pr-2 pl-11"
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
				<li key={item.id} className="text-sm">
					{/* Phone: the name doesn't share a line with anything — a long
					 * product name and the figures both want the full width, and
					 * truncating the name to fit them on one line loses the thing
					 * the row exists to say. Price, count and the receipt link move
					 * to their own line underneath. */}
					<div className="flex flex-col gap-1 sm:hidden">
						<span className="truncate">{item.name}</span>
						<div className="flex items-center justify-between gap-3">
							<span className="flex items-baseline gap-3 font-mono tabular-nums">
								{formatCurrency(item.totalCents)}
								<span className="text-base-content/70">
									×{item.purchaseCount}
								</span>
							</span>
							<Link
								to={receiptsHrefForProductType(item.id, period)}
								className="focus-ring shrink-0 rounded-field text-base-content/70 hover:text-base-content hover:underline"
							>
								View receipt
							</Link>
						</div>
					</div>
					{/* Desktop/tablet: unchanged layout — one line, just a text
					 * link now rather than a bare icon. */}
					<div className="hidden items-center gap-3 sm:flex">
						<span className="min-w-0 flex-1 truncate">{item.name}</span>
						<span className="shrink-0 font-mono tabular-nums">
							{formatCurrency(item.totalCents)}
						</span>
						<span className="w-8 shrink-0 text-right font-mono text-base-content/70 tabular-nums">
							×{item.purchaseCount}
						</span>
						<Link
							to={receiptsHrefForProductType(item.id, period)}
							className="focus-ring shrink-0 rounded-field text-base-content/70 hover:text-base-content hover:underline"
						>
							View receipt
						</Link>
					</div>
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
