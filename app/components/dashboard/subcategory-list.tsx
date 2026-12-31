import { type ReactNode, useId, useState } from "react";
import { Link, useFetcher } from "react-router";
import { CategorySwatch } from "~/components/dashboard/category-swatch";
import { CaretRightIcon } from "~/components/icons";
import { LIST_ROW, ListToggle } from "~/components/ui/list-section";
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
 * One set of columns for a row and the products under it — swatch, name,
 * amount, share, caret — so an open row's figures run down the same lines.
 */
const COLUMNS =
	"grid w-full grid-cols-[0.75rem_minmax(0,1fr)_auto_2rem_0.75rem] items-center gap-x-3 text-left text-sm";

/**
 * "Top subcategories" — the period's subcategories ranked by spend, each row
 * expandable into the products behind it.
 *
 * The expansion is the only thing on the dashboard that drills. Everything
 * else the page shows is a whole; this is the one place a reader can ask "what
 * *is* that €71.60 of cheese", and the answer arrives in place rather than on
 * another screen, so the ranking it came from stays on the page beside it.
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
		<>
			<ul>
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
				<ListToggle
					expanded={showAll}
					onToggle={() => setShowAll((v) => !v)}
					collapsedLabel={`Show all ${rows.length} subcategories`}
				/>
			)}
		</>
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
		<li className={LIST_ROW}>
			<button
				type="button"
				aria-expanded={open}
				aria-controls={open ? regionId : undefined}
				onClick={() => {
					ensureLoaded();
					setOpen((v) => !v);
				}}
				onPointerEnter={ensureLoaded}
				onFocus={ensureLoaded}
				// Over the row's own hairline, so the two make 44px together.
				className={`row-wash -mb-px min-h-11 cursor-pointer ${COLUMNS}`}
			>
				<CategorySwatch
					colorVar={
						row.swatchCategoryId
							? CATEGORY_COLOR_VAR[row.swatchCategoryId]
							: UNCATEGORISED.colorVar
					}
				/>
				<span>{row.name}</span>
				<span className="font-mono tabular-nums">
					{formatCurrency(row.totalCents)}
				</span>
				<span className="text-right font-mono text-base-content/80 text-xs tabular-nums">
					{formatShareLabel(row.sharePercent)}
				</span>
				{/* One right-pointing caret that turns down, on the same transition
				 * as `ListToggle`'s, rather than swapping between two icons. */}
				<CaretRightIcon
					aria-hidden="true"
					className={`h-3 w-3 text-base-content/80 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
				/>
			</button>
			{open && (
				<div
					id={regionId}
					// Polite rather than silent: an expansion still loading when
					// opened (the preload hasn't resolved yet) updates in place
					// with no focus move to announce it.
					aria-live="polite"
					className="pb-2"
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
		return <ItemNote>Loading products…</ItemNote>;
	}
	if (expansion.status === "error") {
		return (
			<ItemNote>
				<span className="text-error">Couldn't load these products.</span>{" "}
				<button
					type="button"
					onClick={onRetry}
					className="focus-ring min-h-11 cursor-pointer rounded-field font-medium text-base-content hover:underline"
				>
					Try again
				</button>
			</ItemNote>
		);
	}
	if (expansion.items.length === 0) {
		return <ItemNote>No products on record for this subcategory.</ItemNote>;
	}

	const shown = expansion.items.slice(0, ITEM_CAP);
	const rest = expansion.items.length - shown.length;

	return (
		<ul>
			{shown.map((item) => (
				<li key={item.id}>
					<Link
						to={receiptsHrefForProductType(item.id, period)}
						prefetch="intent"
						className={`row-wash min-h-11 py-1 lg:min-h-9 ${COLUMNS}`}
					>
						<span className="wrap-anywhere col-start-2">
							<span className="sr-only">View receipts for </span>
							{item.name}
						</span>
						<span className="font-mono tabular-nums">
							{formatCurrency(item.totalCents)}
						</span>
						<span className="text-right font-mono text-base-content/80 text-xs tabular-nums">
							×{item.purchaseCount}
						</span>
					</Link>
				</li>
			))}
			{rest > 0 && (
				<li>
					<ItemNote>
						+{rest} more {rest === 1 ? "product" : "products"}, smaller than
						these
					</ItemNote>
				</li>
			)}
		</ul>
	);
}

/** A line under an open row, starting where its name does. */
function ItemNote({ children }: { children: ReactNode }) {
	return <p className="py-2 pl-6 text-base-content/80 text-sm">{children}</p>;
}
