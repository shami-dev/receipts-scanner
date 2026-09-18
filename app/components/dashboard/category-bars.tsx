import type { CSSProperties } from "react";
import type { CategoryBar } from "~/lib/category-breakdown";
import { formatCurrency, formatShareLabel } from "~/lib/format";

/**
 * "By category" — one row per category, largest first, with the
 * uncategorised remainder always last: name, a horizontal bar scaled to the
 * largest bar, the amount, and its share, every figure printed — nothing here
 * waits on a hover. One row shape at every width, from a phone panel to a
 * full-width desktop one, so there is no separate narrow-screen layout to
 * keep in step with this one.
 *
 * Rows are full-bleed and divided by hairlines, so the hover/active wash runs
 * edge to edge of the panel. The body wrapper therefore has no padding of its
 * own; each row carries the header's `insetX` (`px-3 sm:px-4`) itself.
 *
 * The name column is a fixed width, so bars start at the same x whatever the
 * row's name length; a name past that truncates with no hover fallback — its
 * accessible name still carries the full text. 5.5rem below `sm`, tight
 * enough that a 320px panel (this app's floor) still leaves the bar a real
 * minimum width (`minmax(1.5rem, 1fr)`) rather than the 0px it collapsed to
 * at `StoreTable`'s wider 7rem; 10rem from `sm`, where the panel has room to
 * spare and few names truncate.
 *
 * A bar backed by a real category is also a filter: clicking a row scopes
 * "By subcategory" to it, the same as picking it from that panel's own menu,
 * and clicking the active one again clears the filter. The uncategorised
 * remainder and an off-vocabulary id have no subcategories to scope to, so
 * they stay inert.
 *
 * Colour is the `--cat-*` palette, the app's one place hue carries identity
 * (`app/lib/category-visuals.ts`), but here it is a lookup key and never the
 * only cue: every row is labelled by name. The remainder, and a category id
 * the taxonomy no longer knows, are hatched in grey rather than filled — grey
 * cannot be told from the teal/green end under simulated protanopia, and
 * texture can.
 */
export function CategoryBars({
	bars,
	activeCategoryId,
	onCategoryClick,
}: {
	bars: CategoryBar[];
	/** `""` for no filter. */
	activeCategoryId: string;
	/** Clicking the active category again is how a filter clears. */
	onCategoryClick: (id: string) => void;
}) {
	return (
		<ol
			aria-label="Spend by category, largest first"
			className="flex flex-col divide-y divide-hairline overflow-hidden rounded-b-box"
		>
			{bars.map((bar) => {
				const share = formatShareLabel(bar.sharePercent);
				const clickable = bar.categoryId !== null;
				const active = clickable && bar.id === activeCategoryId;
				// Once a filter is active, every bar it doesn't name fades — the
				// remainder and an off-vocabulary bar included — so the chart itself
				// shows what "By subcategory" is scoped to.
				const dimmed = activeCategoryId !== "" && bar.id !== activeCategoryId;
				return (
					<li key={bar.id}>
						<button
							type="button"
							aria-label={`${bar.label}, ${formatCurrency(bar.cents)}, ${share}`}
							className={`group focus-ring grid w-full grid-cols-[5.5rem_minmax(1.5rem,1fr)_auto_2.5rem] items-center gap-2 px-3 py-3 text-left text-sm transition-colors sm:grid-cols-[10rem_minmax(3rem,1fr)_auto_2.75rem] sm:gap-3 sm:px-4 ${active ? "bg-wash" : ""} ${clickable ? "cursor-pointer hover:bg-wash" : "cursor-default"}`}
							{...(clickable
								? {
										"aria-pressed": active,
										onClick: () => onCategoryClick(bar.id),
									}
								: {})}
						>
							<span className="truncate sm:text-base">{bar.label}</span>
							<span
								aria-hidden="true"
								className="h-2 overflow-hidden rounded-full bg-track"
							>
								<span
									className={`block h-2 rounded-full transition-opacity group-hover:opacity-80 group-focus:opacity-80 ${dimmed ? "opacity-40" : ""}`}
									// A share under half a percent still gets a visible stub
									// rather than collapsing to nothing.
									style={{
										width: `max(2px, ${bar.widthFraction * 100}%)`,
										...fill(bar),
									}}
								/>
							</span>
							<span className="font-mono tabular-nums">
								{formatCurrency(bar.cents)}
							</span>
							<span className="text-right font-mono text-base-content/70 tabular-nums">
								{share}
							</span>
						</button>
					</li>
				);
			})}
		</ol>
	);
}

/**
 * A bar's paint: its `--cat-*` token, or for a hatched bar a 45° stripe of the
 * token over a 30% wash of it, fine enough to read on an 8px bar.
 */
function fill({
	colorVar,
	hatched,
}: Pick<CategoryBar, "colorVar" | "hatched">): CSSProperties {
	return hatched
		? {
				background: `repeating-linear-gradient(45deg, color-mix(in oklch, var(${colorVar}) 30%, transparent) 0 2px, var(${colorVar}) 2px 4px)`,
			}
		: { background: `var(${colorVar})` };
}
