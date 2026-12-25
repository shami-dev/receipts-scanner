import { useId, useState } from "react";
import { Link, useFetcher } from "react-router";
import { ExpandToggle } from "~/components/dashboard/expand-toggle";
import { CaretRightIcon } from "~/components/icons";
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

/** The row's category colour swatch — the same hue By category uses. */
function CategorySquare({ row }: { row: SubcategoryRow }) {
	const colorVar = row.swatchCategoryId
		? CATEGORY_COLOR_VAR[row.swatchCategoryId]
		: UNCATEGORISED.colorVar;
	return (
		<span
			aria-hidden="true"
			className="h-3 w-3 shrink-0 rounded-xs"
			style={{ background: `var(${colorVar})` }}
		/>
	);
}

/**
 * "By subcategory" — the period's subcategories ranked by spend, each row
 * expandable into the products behind it.
 *
 * The expansion is the only thing on the dashboard that drills. Everything
 * else the page shows is a whole; this is the one place a reader can ask "what
 * *is* that €71.60 of cheese", and the answer arrives in place rather than on
 * another screen, so the ranking it came from stays on the page beside it.
 *
 * Rows are ranked by spend; the swatch carries the category's colour and the
 * printed amount and share carry the numbers.
 *
 * A visible row's products come from `preloadedItems` (shipped with the page
 * for the initial top rows) or, failing that, from its own fetcher
 * (`SubcategoryListRow`), started on intent — hover, focus, or the click that
 * opens it — rather than for every row the moment it mounts. Every row keeps
 * its own open/closed state, so opening a second row does not close the
 * first. `cap`/"Show all" governs which rows exist at all — a row that isn't
 * rendered yet fetches nothing.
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

	const visible = showAll ? rows : rows.slice(0, cap);
	const hidden = rows.length - cap;

	return (
		// `data-subs-expanded` is read by the dashboard grid (`:has()`), which
		// reflows into a bento when the full list is open.
		<div
			data-subs-expanded={showAll && hidden > 0}
			className="flex flex-col overflow-hidden rounded-b-box"
		>
			<ul className="flex flex-col divide-y divide-hairline">
				{visible.map((row) => (
					<SubcategoryListRow
						key={row.id}
						row={row}
						regionId={`${instance}-${row.id}`}
						period={period}
						fromIso={fromIso}
						toIso={toIso}
						preloadedItems={preloadedItems}
					/>
				))}
			</ul>
			{hidden > 0 && (
				<ExpandToggle
					expanded={showAll}
					onToggle={() => setShowAll((v) => !v)}
					collapsedLabel={`Show all ${rows.length} subcategories`}
				/>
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
	regionId,
	period,
	fromIso,
	toIso,
	preloadedItems,
}: {
	row: SubcategoryRow;
	regionId: string;
	period: DashboardPeriod;
	fromIso: string;
	toIso: string;
	preloadedItems: Record<string, SubcategoryItem[]>;
}) {
	const [open, setOpen] = useState(false);
	const fetcher = useFetcher<SubcategoryItemsResponse | { error: string }>();
	// One right-pointing caret that turns down, on the same transition as
	// `ExpandToggle`'s, rather than swapping between two icons.
	const caretClass = `h-4 w-4 text-base-content/70 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${open ? "rotate-90" : ""}`;
	const preloaded = preloadedItems[row.id];

	// Started on hover/focus (to have the products ready by the time a click
	// lands) or by the click itself, whichever comes first — never on mount,
	// so a row nobody touches never fetches. Skipped once already in flight
	// or resolved, and entirely when the caller already shipped this row's
	// items (the initially-visible rows, preloaded server-side by the
	// dashboard loader).
	function ensureLoaded() {
		if (preloaded !== undefined) return;
		if (fetcher.state !== "idle" || fetcher.data !== undefined) return;
		fetcher.load(subcategoryItemsUrl(row.id, fromIso, toIso));
	}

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
			 * next ("45% of total") — there is no room for a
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
				onClick={() => {
					ensureLoaded();
					setOpen((v) => !v);
				}}
				onPointerEnter={ensureLoaded}
				onFocus={ensureLoaded}
				// Full-bleed rows divided by hairlines, like By category, so
				// the hover wash runs edge to edge; `px-4` is the header's inset.
				className="focus-ring-inset flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-wash sm:hidden cursor-pointer"
			>
				<CategorySquare row={row} />
				<span className="flex min-w-0 flex-1 flex-col gap-1">
					<span className="truncate text-sm leading-5">{row.name}</span>
					<span className="truncate text-base-content/70 text-sm leading-5">
						{formatCurrency(row.totalCents)} ·{" "}
						{formatShareLabel(row.sharePercent)} of total
					</span>
				</span>
				<CaretRightIcon
					aria-hidden="true"
					className={`shrink-0 ${caretClass}`}
				/>
			</button>
			{/* Desktop/tablet row: swatch, name, amount and share each
			 * their own column, full-bleed like the phone row. */}
			<button
				type="button"
				aria-expanded={open}
				aria-controls={regionId}
				onClick={() => {
					ensureLoaded();
					setOpen((v) => !v);
				}}
				onPointerEnter={ensureLoaded}
				onFocus={ensureLoaded}
				className="focus-ring-inset hidden w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-wash sm:grid sm:grid-cols-[0.75rem_minmax(0,1fr)_5rem_3rem_1rem] cursor-pointer"
			>
				<CategorySquare row={row} />
				<span className="min-w-0 truncate text-base leading-5">{row.name}</span>
				<span className="text-right font-mono text-sm tabular-nums">
					{formatCurrency(row.totalCents)}
				</span>
				<span className="text-right font-mono text-base-content/70 text-sm tabular-nums">
					{formatShareLabel(row.sharePercent)}
				</span>
				<CaretRightIcon aria-hidden="true" className={caretClass} />
			</button>
			{open && (
				<div
					id={regionId}
					// Polite rather than silent: an expansion still loading when
					// opened (the preload hasn't resolved yet) updates in place
					// with no focus move to announce it.
					aria-live="polite"
					// `pl-10` is the row's `px-4` + the 12px swatch + its
					// `gap-3`, so the products start under the row's name.
					className="bg-wash py-4 pr-4 pl-10"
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
export function ItemList({
	expansion,
	period,
	onRetry,
}: {
	expansion: RowExpansion;
	period: DashboardPeriod;
	/** A failed load needs its own retry — closing and reopening the row
	 *  doesn't fetch again, since `ensureLoaded` sees `fetcher.data` is
	 *  already set (to the error). */
	onRetry: () => void;
}) {
	if (expansion.status === "loading") {
		return <p className="text-base-content/70 text-sm">Loading products…</p>;
	}
	if (expansion.status === "error") {
		return (
			<p className="text-error text-sm">
				Couldn't load these products.{" "}
				<button type="button" onClick={onRetry} className="text-link">
					Try again
				</button>
			</p>
		);
	}
	if (expansion.items.length === 0) {
		return (
			<p className="text-base-content/70 text-sm">
				No products on record for this subcategory.
			</p>
		);
	}

	const shown = expansion.items.slice(0, ITEM_CAP);
	const rest = expansion.items.length - shown.length;

	return (
		// Out over the band's own padding, which each row takes on instead, so a
		// row's hover runs edge to edge and its text stays put.
		<ul className="-my-2 -mr-4 -ml-10 flex flex-col">
			{shown.map((item) => (
				<li key={item.id} className="row-link-host py-2 pr-4 pl-10 text-sm">
					{/* One layout at every width: the name on its own line, then price,
					 * count and the receipt link underneath. A long product name and the
					 * figures both want the full width, and truncating the name to fit
					 * them on one line loses the thing the row exists to say. */}
					<div className="flex flex-col gap-2">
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
								prefetch="intent"
								className="row-link text-link shrink-0 text-base-content/70"
							>
								View receipt<span className="sr-only"> for {item.name}</span>
							</Link>
						</div>
					</div>
				</li>
			))}
			{rest > 0 && (
				<li className="py-2 pr-4 pl-10 text-base-content/70 text-xs">
					+{rest} more {rest === 1 ? "product" : "products"}, smaller than these
				</li>
			)}
		</ul>
	);
}
