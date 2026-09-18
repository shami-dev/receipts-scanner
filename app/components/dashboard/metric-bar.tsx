/**
 * The one bar style the whole dashboard uses: an 8px, fully-rounded track in
 * `bg-track` with a single fill. No gradients — a bar here is a magnitude,
 * and identity is still the row label next to it, not the bar itself.
 *
 * Tones, all cleared against `base-100`:
 * - `primary` — spend. One series, one colour (6.15:1).
 * - `neutral` — the Mirror's concentration bars (`base-content/55`, 3.16:1).
 *   Concentration is descriptive, so it does not wear the money colour.
 * - `muted` — the grouped "Independent / other" chain row (`base-content/45`,
 *   2.47:1); always paired with a visible label, never standing alone.
 *
 * `colorVar` is the one deliberate exception: "Top subcategories" ties a
 * row's bar to its parent category's `--cat-*` token (`category-visuals.ts`),
 * the same colour "By category" fills that category's own bar with, so a
 * reader can match a subcategory back to its category by eye. It overrides
 * `tone` entirely rather than adding a fourth tone, since a `--cat-*` value
 * isn't one of this component's own colours.
 */
export type MetricBarTone = "primary" | "neutral" | "muted";

/** The one bar track — 8px (on the 4px grid), fully rounded, `bg-track`. Was
 *  exported while a second bar component shared it; local again now that this
 *  is the only bar on the page. */
const BAR_TRACK = "h-2 overflow-hidden rounded-full bg-track";

const FILL: Record<MetricBarTone, string> = {
	primary: "bg-primary",
	neutral: "bg-base-content/55",
	muted: "bg-base-content/45",
};

interface MetricBarProps {
	/** 0–1. Clamped, so callers can pass a raw ratio. */
	fraction: number;
	tone?: MetricBarTone;
	/** A `--cat-*` custom property name (e.g. `--cat-frozen`) — overrides `tone`. */
	colorVar?: string;
	className?: string;
}

export function MetricBar({
	fraction,
	tone = "primary",
	colorVar,
	className,
}: MetricBarProps) {
	const pct = Math.max(0, Math.min(1, fraction)) * 100;
	return (
		<div className={`${BAR_TRACK} ${className ?? ""}`}>
			<div
				className={`h-2 rounded-full ${colorVar ? "" : FILL[tone]}`}
				style={{
					width: `${pct.toFixed(1)}%`,
					...(colorVar ? { background: `var(${colorVar})` } : {}),
				}}
			/>
		</div>
	);
}
