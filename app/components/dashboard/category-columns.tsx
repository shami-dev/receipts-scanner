import type { CSSProperties } from "react";
import { ChartTooltip } from "~/components/dashboard/chart-tooltip";
import { ReceiptIcon } from "~/components/icons";
import { SubcategoryImage } from "~/components/subcategory-image";
import { type CategoryBar, formatShareLabel } from "~/lib/category-breakdown";
import { UNCATEGORISED } from "~/lib/category-visuals";
import { formatCurrency } from "~/lib/format";

/**
 * "By category" — the period's spend as one column per category, largest
 * first, with the uncategorised remainder always last.
 *
 * There is no y-axis. Each column prints its share over its bar, permanently
 * — nothing here waits on a hover — joined above by its amount, stacked on
 * its own line, once the column is wide enough for both (`amountVisibility`),
 * and its food glyph underneath.
 * The tallest bar is the chart's ceiling. The short name under the glyph
 * shows only when the columns are wide enough for it (`nameVisibility`); a
 * hover or focus anywhere on the column reveals the full name in a
 * `ChartTooltip` pinned above the label at every bar height — a short bar's
 * label sits close to the baseline, so the tooltip can't anchor to the bar
 * itself the way "By month"'s does, only to the label's own top edge.
 *
 * A bar backed by a real category is also a filter: clicking it (or its
 * ranked-list row below `sm`) scopes "By subcategory" to it, the same as
 * picking it from that panel's own menu, and clicking the active one again
 * clears the filter. The uncategorised remainder and an off-vocabulary id
 * have no subcategories to scope to, so they stay inert.
 *
 * Colour is the `--cat-*` palette, the app's one place hue carries identity
 * (`app/lib/category-visuals.ts`), but here it is a lookup key and never the
 * only cue: each bar is 60% of its column, so no two fills touch, and every
 * column is labelled on the mark. The remainder, and a category id the taxonomy
 * no longer knows, are hatched in grey rather than filled — grey cannot be told
 * from the teal/green end under simulated protanopia, and texture can.
 *
 * Below `sm` the columns are too narrow for their labels, so the panel shows
 * the same bars as a ranked list instead.
 */
export function CategoryColumns({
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
		<>
			<div className="sm:hidden">
				<CategoryRankedList
					bars={bars}
					activeCategoryId={activeCategoryId}
					onCategoryClick={onCategoryClick}
				/>
			</div>
			{/* Measured by the panel, not the viewport: a half-width panel at `lg`
			 * is narrower than a full-width one at `md`. */}
			<div className="@container hidden sm:block">
				<CategoryColumnPlot
					bars={bars}
					activeCategoryId={activeCategoryId}
					onCategoryClick={onCategoryClick}
				/>
			</div>
		</>
	);
}

/**
 * A bar's paint: its `--cat-*` token, or for a hatched bar a 45° stripe of the
 * token over a 30% wash of it, fine enough to read on a 12px list swatch.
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

/**
 * When the short name under a column shows, by column count. A name is at most
 * seven characters (`CATEGORY_SHORT_NAMES`) — "Produce", the widest, measures
 * 48px — so a name wants a column of about 54px: up to six columns always have
 * that from `sm` up (a 566px plot at the narrowest), seven or eight from a 27rem
 * plot (which a half-width panel at 1024px, 444px, just clears), nine or more
 * from 42rem. A hidden name keeps its line (`invisible`, not `hidden`), so the
 * chart is one height whatever the count.
 *
 * Whole class strings rather than built ones: Tailwind only generates what it
 * can read literally.
 */
function nameVisibility(count: number): string {
	if (count <= 6) return "";
	if (count <= 8) return "invisible @min-[27rem]:visible";
	return "invisible @min-[42rem]:visible";
}

/**
 * The permanent label over each bar: amount above share, stacked, where there
 * is room for both lines; share alone where there is not. Stacked rather than
 * on one line ("€891.70 · 18%") so each line only has to clear a column on
 * its own — "€1,234.56", the widest realistic amount, measures about 76px,
 * against ~110px for the two joined on one line — which is what lets this
 * clear far more of this app's own 12-category-plus-remainder charts: always
 * up to four columns, from 27rem for five or six, from 42rem for seven to
 * nine, from 53rem for ten to twelve, from 57rem for thirteen (this app's
 * taxonomy ceiling: twelve categories plus the remainder). Below each
 * threshold the chart keeps the plain share, same as before this label
 * existed — as does anything past thirteen: a stale category id the taxonomy
 * no longer knows draws its own hatched bar rather than folding into another
 * one, so a chart carrying pre-migration rows can in principle exceed the
 * ceiling, and there is no width this app's panels reach that fourteen-plus
 * narrow columns could show two lines in anyway.
 *
 * Two blocks occupy the same slot and swap by breakpoint rather than one
 * block's content changing, so the whole-class-string rule above applies here
 * too: `full` and `percentOnly` are each a complete, literal pair.
 */
function amountVisibility(count: number): {
	full: string;
	percentOnly: string;
} {
	if (count <= 4) return { full: "flex", percentOnly: "hidden" };
	if (count <= 6)
		return {
			full: "hidden @min-[27rem]:flex",
			percentOnly: "@min-[27rem]:hidden",
		};
	if (count <= 9)
		return {
			full: "hidden @min-[42rem]:flex",
			percentOnly: "@min-[42rem]:hidden",
		};
	if (count <= 12)
		return {
			full: "hidden @min-[53rem]:flex",
			percentOnly: "@min-[53rem]:hidden",
		};
	if (count <= 13)
		return {
			full: "hidden @min-[57rem]:flex",
			percentOnly: "@min-[57rem]:hidden",
		};
	return { full: "hidden", percentOnly: "" };
}

function CategoryGlyph({ bar }: { bar: CategoryBar }) {
	if (bar.categoryId !== null) {
		return <SubcategoryImage subcategory={null} categoryId={bar.categoryId} />;
	}
	if (bar.id === UNCATEGORISED.id) {
		return <ReceiptIcon className="size-5 text-base-content/70" />;
	}
	return null;
}

/**
 * The body is 256px — the `h-52` plot, `mt-2`, the 20px glyph, `mt-1` and the
 * 16px name line — so with the panel's `py-5` it comes to `PanelEmpty`'s 296px
 * and By month's chart height.
 */
function CategoryColumnPlot({
	bars,
	activeCategoryId,
	onCategoryClick,
}: {
	bars: CategoryBar[];
	activeCategoryId: string;
	onCategoryClick: (id: string) => void;
}) {
	const names = nameVisibility(bars.length);
	const amountLabel = amountVisibility(bars.length);
	return (
		<ol
			aria-label="Spend by category, largest first"
			className="grid auto-cols-fr grid-flow-col"
		>
			{bars.map((bar, i) => {
				// A bar never collapses to nothing: a share under half a pixel still
				// has a column, a label and a tooltip, so it gets a visible stub.
				const height = `max(2px, ${bar.heightFraction * 100}%)`;
				const share = formatShareLabel(bar.sharePercent);
				const clickable = bar.categoryId !== null;
				const active = clickable && bar.id === activeCategoryId;
				// Once a filter is active, every bar it doesn't name fades — the
				// remainder and an off-vocabulary bar included — so the chart itself
				// shows what "By subcategory" is scoped to.
				const dimmed = activeCategoryId !== "" && bar.id !== activeCategoryId;
				return (
					<li key={bar.id} className="flex min-w-0 flex-col items-center">
						<button
							type="button"
							aria-label={`${bar.label}, ${formatCurrency(bar.cents)}, ${share}`}
							className={`focus-ring group flex w-full min-w-0 flex-col items-center rounded-field ${clickable ? "cursor-pointer" : "cursor-default"}`}
							{...(clickable
								? {
										"aria-pressed": active,
										onClick: () => onCategoryClick(bar.id),
									}
								: {})}
						>
							<div className="relative h-52 w-full">
								{/* The bars' scale. `top-9` is the tallest bar's headroom: the
								 * label's two 16px lines plus the 4px between label and bar —
								 * reserved whether or not this chart is wide enough to show
								 * both lines, so the chart is one height whatever the tier. */}
								<div className="absolute inset-x-0 top-9 bottom-0">
									<div
										aria-hidden="true"
										className={`absolute inset-x-0 flex-col items-center whitespace-nowrap text-center font-mono text-xs leading-4 tabular-nums ${amountLabel.full}`}
										style={{ bottom: `calc(${height} + 0.25rem)` }}
									>
										{/* Full strength, not muted like the share below it: stacked,
										 * the amount reads as the headline figure and the share as
										 * its secondary line — deliberately unlike the joined single
										 * line this replaced, where both were muted together because
										 * neither could out-rank the other on one line. */}
										<div>{formatCurrency(bar.cents)}</div>
										<div className="text-base-content/70">{share}</div>
									</div>
									<span
										aria-hidden="true"
										className={`absolute inset-x-0 whitespace-nowrap text-center font-mono text-base-content/70 text-xs leading-4 tabular-nums ${amountLabel.percentOnly}`}
										style={{ bottom: `calc(${height} + 0.25rem)` }}
									>
										{share}
									</span>
									<div
										aria-hidden="true"
										className={`absolute bottom-0 left-1/2 w-[60%] max-w-12 -translate-x-1/2 rounded-t-(--radius-field) transition-opacity group-hover:opacity-80 group-focus:opacity-80 ${dimmed ? "opacity-40" : ""}`}
										style={{ height, ...fill(bar) }}
									/>
									{/* Anchored in the same box as the label above, clearing the
									 * label's full two-line height (32px) plus its 4px gap under
									 * it, not just the bar: the label is permanent now, so the
									 * tooltip has to clear it at every bar height, whichever tier
									 * is showing. */}
									<ChartTooltip
										index={i}
										count={bars.length}
										markBottom={`calc(${height} + 2.5rem)`}
										title={bar.label}
									/>
								</div>
							</div>
							{/* The glyph's box is reserved even when there is no glyph, so an
							 * off-vocabulary column's name stays on the others' line. */}
							<span
								aria-hidden="true"
								className="mt-2 flex size-5 items-center justify-center"
							>
								<CategoryGlyph bar={bar} />
							</span>
							<span
								aria-hidden="true"
								className={`mt-1 max-w-full truncate text-xs leading-4 ${names}`}
							>
								{bar.shortLabel}
							</span>
						</button>
					</li>
				);
			})}
		</ol>
	);
}

/**
 * The phone layout, and the gallery's preview of it: the same bars as ranked
 * rows — swatch, full name, amount, share. Every figure is printed, so nothing
 * here waits on a hover. A row backed by a real category is the same filter
 * as a column's click — there is no separate hover state to lose down here.
 */
export function CategoryRankedList({
	bars,
	activeCategoryId,
	onCategoryClick,
}: {
	bars: CategoryBar[];
	activeCategoryId: string;
	onCategoryClick: (id: string) => void;
}) {
	return (
		<ol
			aria-label="Spend by category, largest first"
			className="flex flex-col gap-2"
		>
			{bars.map((bar) => {
				const clickable = bar.categoryId !== null;
				const active = clickable && bar.id === activeCategoryId;
				// Same rule as the columns: once a filter is active, every swatch it
				// doesn't name fades. Only the swatch, not the figures beside it —
				// every row's numbers stay exactly as legible as the doc comment
				// above promises, filtered or not.
				const dimmed = activeCategoryId !== "" && bar.id !== activeCategoryId;
				return (
					<li key={bar.id}>
						<button
							type="button"
							className={`grid w-full grid-cols-[0.75rem_minmax(0,1fr)_auto_2.75rem] items-center gap-3 rounded-field px-1 py-1 text-left text-sm ${active ? "bg-wash" : ""} ${clickable ? "cursor-pointer" : "cursor-default"}`}
							{...(clickable
								? {
										"aria-pressed": active,
										onClick: () => onCategoryClick(bar.id),
									}
								: {})}
						>
							<span
								aria-hidden="true"
								className={`size-3 rounded-sm transition-opacity ${dimmed ? "opacity-40" : ""}`}
								style={fill(bar)}
							/>
							<span className="truncate">{bar.label}</span>
							<span className="font-mono tabular-nums">
								{formatCurrency(bar.cents)}
							</span>
							<span className="text-right font-mono text-base-content/70 tabular-nums">
								{formatShareLabel(bar.sharePercent)}
							</span>
						</button>
					</li>
				);
			})}
		</ol>
	);
}
