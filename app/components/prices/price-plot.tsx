import type { PriceLine } from "~/lib/prices/price-line";

/** What one thing has cost in one store over the last year. */
export function PricePlot({
	line: { title, change, path, area, dots, marks, start, end, says },
}: {
	line: PriceLine;
}) {
	return (
		<section className="pt-4">
			<h3 className="flex items-baseline justify-between gap-3 font-semibold text-ink leading-5">
				<span className="wrap-anywhere min-w-0">{title}</span>
				{change ? (
					<span className="printed">{change}</span>
				) : (
					<span className="shrink-0 font-normal text-base-content text-sm">
						No change
					</span>
				)}
			</h3>
			<div role="img" aria-label={says} className="price-plot">
				<svg
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
					aria-hidden="true"
				>
					<path d={area} fill="var(--draw-area)" />
					<path
						d={path}
						fill="none"
						stroke="var(--color-primary)"
						strokeWidth={2.5}
						vectorEffect="non-scaling-stroke"
					/>
				</svg>
				{dots.map(({ x, y, isLast }, index) => (
					<i
						// biome-ignore lint/suspicious/noArrayIndexKey: dots of one line, never reordered
						key={index}
						data-last={isLast || undefined}
						style={{ left: `${x}%`, top: `${y}%` }}
					/>
				))}
				{marks.map(({ x, y, price, side, isBelow }) => (
					<b
						key={side}
						data-side={side}
						data-below={isBelow || undefined}
						style={{ left: `${x}%`, top: `${y}%` }}
					>
						{price}
					</b>
				))}
			</div>
			<p className="flex justify-between pt-1 text-sm">
				<span>{start}</span>
				<span>{end}</span>
			</p>
		</section>
	);
}
