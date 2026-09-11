import { useId } from "react";
import { formatCurrency } from "~/lib/format";

/**
 * One ring segment. `colorVar` is a `--cat-*` custom-property name from
 * `app/lib/category-visuals.ts` — the donut never picks a colour itself, so a
 * category wears the same hue in the ring and in the legend by construction.
 */
export interface DonutSlice {
	id: string;
	label: string;
	cents: number;
	colorVar: string;
	/**
	 * Draw this slice as a 45° hatch in its colour rather than a solid fill.
	 * For the uncategorised remainder, which is not a category and should not
	 * read as one — and, more practically, because grey is the one "hue" that
	 * cannot be told from a teal or a green under simulated protanopia at any
	 * lightness (measured; see docs/design-tokens.md). Texture is the channel
	 * that survives that, the same trick the in-progress month uses in
	 * `ColumnChart`.
	 */
	hatched?: boolean;
}

/**
 * `r` is chosen so the circumference is 100 user units
 * (2πr = 100 → r = 15.915). A slice's `stroke-dasharray` is then its
 * percentage directly, and `stroke-dashoffset` is the running total before it —
 * no trigonometry, no chart library.
 */
const R = 15.915;
const CIRCUMFERENCE = 100;
const STROKE = 5.2;
const VIEWBOX = 42;

/**
 * The gap between two slices, in the same 1%-of-circumference units. At the
 * rendered ring size this is the ~2px surface gap the mark spec asks for: two
 * fills never touch, so a reader is comparing each slice to the ground rather
 * than to its neighbour's edge.
 *
 * A slice under `GAP` is all gap: the clamp below takes its arc to zero (rather
 * than negative, which would draw a full ring) and it shows up only in the
 * legend. It still advances the offset by its true share, so the slices after
 * it stay in the right place and the ring keeps adding up.
 */
const GAP = 0.7;

/**
 * "By category" — a hand-rolled donut of the period's spend, with the total in
 * the middle and a ranked legend beside it.
 *
 * Two orders on one panel, deliberately:
 *
 * - the **ring** is drawn in `slices` order, which the caller fixes (see
 *   `DONUT_RING_ORDER`). It does not re-sort by spend, so a category keeps its
 *   position on the ring from one period to the next and the shape of the ring
 *   is comparable across periods. It is also what makes the palette's adjacency
 *   guarantee true of the rendered chart rather than of one month's data.
 * - the **legend** is ranked by spend, because that is the question a reader
 *   actually brings to it, and it carries the name, the amount and the share on
 *   every row — identity is never colour alone.
 *
 * The SVG itself is `aria-hidden`: everything it encodes is in the legend list
 * below/beside it, in text. The per-slice `<title>` is there for the pointer
 * tooltip, not for assistive tech.
 */
export function CategoryDonut({
	slices,
	totalCents,
	totalLabel = "Total spent",
}: {
	slices: DonutSlice[];
	/** The centre figure. Also the denominator for every share. */
	totalCents: number;
	totalLabel?: string;
}) {
	const drawn = slices.filter((slice) => slice.cents > 0);
	// Shares are taken against the slices, not against `totalCents`, so the ring
	// and its legend can never disagree with each other. The caller is expected
	// to hand over a set that sums to `totalCents` — `buildCategoryBreakdown`
	// guarantees it — and if one ever does not, the percentages stay internally
	// consistent and only the centre figure reads high or low.
	const denominator = drawn.reduce((sum, slice) => sum + slice.cents, 0);
	const share = (cents: number) =>
		denominator > 0 ? (cents / denominator) * 100 : 0;

	let offset = 0;
	const arcs = drawn.map((slice) => {
		const percent = share(slice.cents);
		const start = offset;
		offset += percent;
		return { slice, percent, start };
	});

	const ranked = [...drawn].sort((a, b) => b.cents - a.cents);

	// Namespaced per instance: two donuts on one page would otherwise share one
	// `<pattern>` id and the second would win.
	const instance = useId();
	const hatchId = (slice: DonutSlice) => `${instance}-hatch-${slice.id}`;
	const paint = (slice: DonutSlice) =>
		slice.hatched ? `url(#${hatchId(slice)})` : `var(${slice.colorVar})`;

	return (
		// Laid out by its panel's width, not the viewport's: in the dashboard's
		// 2×2 a half-width panel at `lg` is narrower than a full-width one at
		// `md`, and a legend set beside the ring there truncated every name.
		<div className="@container">
			<div className="flex flex-col items-center gap-6 @lg:flex-row @lg:gap-8">
				<div className="relative shrink-0">
					<svg
						viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
						className="h-44 w-44 @lg:h-52 @lg:w-52"
						aria-hidden="true"
					>
						{/* Inert: the SVG is decorative, the legend carries the figures. */}
						<title>Spend by category</title>
						<defs>
							{drawn
								.filter((slice) => slice.hatched)
								.map((slice) => (
									<pattern
										key={slice.id}
										id={hatchId(slice)}
										width="1.6"
										height="1.6"
										patternUnits="userSpaceOnUse"
										patternTransform="rotate(45)"
									>
										<rect
											width="1.6"
											height="1.6"
											fill={`var(${slice.colorVar})`}
											opacity="0.3"
										/>
										<rect
											width="0.8"
											height="1.6"
											fill={`var(${slice.colorVar})`}
										/>
									</pattern>
								))}
						</defs>
						{/* No track circle under the arcs: the slices always fill the ring,
						 * so the only thing a track would show through is the gaps — and
						 * those are meant to be the panel's own ground, not a grey ring
						 * that reads as a twelfth slice. */}
						{arcs.map(({ slice, percent, start }) => (
							<circle
								key={slice.id}
								cx={VIEWBOX / 2}
								cy={VIEWBOX / 2}
								r={R}
								fill="none"
								stroke={paint(slice)}
								strokeWidth={STROKE}
								strokeDasharray={`${Math.max(0, percent - GAP)} ${CIRCUMFERENCE - Math.max(0, percent - GAP)}`}
								// Dash offsets run clockwise from 3 o'clock; the rotation puts
								// the first slice at 12 o'clock, where a reader starts.
								strokeDashoffset={CIRCUMFERENCE - start}
								transform={`rotate(-90 ${VIEWBOX / 2} ${VIEWBOX / 2})`}
							>
								<title>{`${slice.label} · ${formatCurrency(slice.cents)} · ${percent.toFixed(1)}%`}</title>
							</circle>
						))}
					</svg>
					<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
						<span className="font-mono font-semibold text-xl tabular-nums">
							{formatCurrency(totalCents)}
						</span>
						<span className="text-base-content/70 text-xs">{totalLabel}</span>
					</div>
				</div>

				<ul className="flex w-full min-w-0 flex-col gap-2">
					{ranked.map((slice) => (
						<li
							key={slice.id}
							className="flex items-baseline gap-3 text-sm leading-tight"
						>
							<span
								aria-hidden="true"
								className="mt-1 size-3 shrink-0 rounded-sm"
								style={
									slice.hatched
										? {
												background: `repeating-linear-gradient(45deg, color-mix(in oklch, var(${slice.colorVar}) 30%, transparent) 0 2px, var(${slice.colorVar}) 2px 4px)`,
											}
										: { background: `var(${slice.colorVar})` }
								}
							/>
							<span className="min-w-0 flex-1 truncate">{slice.label}</span>
							<span className="shrink-0 font-mono tabular-nums">
								{formatCurrency(slice.cents)}
							</span>
							<span className="w-11 shrink-0 text-right font-mono text-base-content/70 tabular-nums">
								{share(slice.cents).toFixed(1)}%
							</span>
						</li>
					))}
				</ul>
			</div>
		</div>
	);
}
