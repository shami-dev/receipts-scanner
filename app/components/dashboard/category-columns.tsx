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
 * There is no y-axis. Each column prints its share of the period over its bar
 * and its food glyph under it, and the tallest bar is the chart's ceiling; the
 * amount is one hover or focus away in the shared `ChartTooltip`. The short
 * name under the glyph shows only when the columns are wide enough for it
 * (`nameVisibility`) — the tooltip names every column either way.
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
export function CategoryColumns({ bars }: { bars: CategoryBar[] }) {
	return (
		<>
			<div className="sm:hidden">
				<CategoryRankedList bars={bars} />
			</div>
			{/* Measured by the panel, not the viewport: a half-width panel at `lg`
			 * is narrower than a full-width one at `md`. */}
			<div className="@container hidden sm:block">
				<CategoryColumnPlot bars={bars} />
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
function CategoryColumnPlot({ bars }: { bars: CategoryBar[] }) {
	const names = nameVisibility(bars.length);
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
				return (
					<li
						key={bar.id}
						// biome-ignore lint/a11y/noNoninteractiveTabindex: focus is how a keyboard reader gets the amount the hover tooltip shows
						tabIndex={0}
						className="focus-ring group flex min-w-0 flex-col items-center rounded-field"
					>
						<div className="relative h-52 w-full">
							{/* The bars' scale. `top-5` is the tallest bar's headroom: its
							 * 16px share label plus the 4px between label and bar. */}
							<div className="absolute inset-x-0 top-5 bottom-0">
								<span
									aria-hidden="true"
									// Out of the tooltip's way — the tooltip repeats it.
									className="absolute inset-x-0 whitespace-nowrap text-center font-mono text-base-content/70 text-xs leading-4 tabular-nums transition-opacity group-hover:opacity-0 group-focus:opacity-0"
									style={{ bottom: `calc(${height} + 0.25rem)` }}
								>
									{share}
								</span>
								<div
									aria-hidden="true"
									className="absolute bottom-0 left-1/2 w-[60%] max-w-12 -translate-x-1/2 rounded-t-(--radius-field) transition-opacity group-hover:opacity-80 group-focus:opacity-80"
									style={{ height, ...fill(bar) }}
								/>
								<ChartTooltip
									index={i}
									count={bars.length}
									markBottom={height}
									title={bar.label}
									value={`${formatCurrency(bar.cents)} · ${share}`}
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
					</li>
				);
			})}
		</ol>
	);
}

/**
 * The phone layout, and the gallery's preview of it: the same bars as ranked
 * rows — swatch, full name, amount, share. Every figure is printed, so nothing
 * here waits on a hover.
 */
export function CategoryRankedList({ bars }: { bars: CategoryBar[] }) {
	return (
		<ol
			aria-label="Spend by category, largest first"
			className="flex flex-col gap-2"
		>
			{bars.map((bar) => (
				<li
					key={bar.id}
					className="grid grid-cols-[0.75rem_minmax(0,1fr)_auto_2.75rem] items-center gap-3 text-sm"
				>
					<span
						aria-hidden="true"
						className="size-3 rounded-sm"
						style={fill(bar)}
					/>
					<span className="truncate">{bar.label}</span>
					<span className="font-mono tabular-nums">
						{formatCurrency(bar.cents)}
					</span>
					<span className="text-right font-mono text-base-content/70 tabular-nums">
						{formatShareLabel(bar.sharePercent)}
					</span>
				</li>
			))}
		</ol>
	);
}
