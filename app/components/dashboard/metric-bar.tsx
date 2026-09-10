/**
 * The one bar style the whole dashboard uses: a 10px, fully-rounded track in
 * `bg-base-300/70` with a single fill. No gradients, no per-row hue — a bar
 * here is a magnitude, and identity comes from the row label next to it.
 *
 * Tones, all cleared against `base-100`:
 * - `primary` — spend. One series, one colour (6.15:1).
 * - `neutral` — the Mirror's concentration bars (`base-content/55`, 3.16:1).
 *   Concentration is descriptive, so it does not wear the money colour.
 * - `muted` — the grouped "Independent / other" chain row (`base-content/45`,
 *   2.47:1); always paired with a visible label, never standing alone.
 */
export type MetricBarTone = "primary" | "neutral" | "muted";

/** The one bar track — 10px, fully rounded, `base-300/70`. Was exported while
 *  a second bar component shared it; local again now that this is the only
 *  bar on the page. */
const BAR_TRACK = "h-2.5 overflow-hidden rounded-full bg-base-300/70";

const FILL: Record<MetricBarTone, string> = {
	primary: "bg-primary",
	neutral: "bg-base-content/55",
	muted: "bg-base-content/45",
};

interface MetricBarProps {
	/** 0–1. Clamped, so callers can pass a raw ratio. */
	fraction: number;
	tone?: MetricBarTone;
	className?: string;
}

export function MetricBar({
	fraction,
	tone = "primary",
	className,
}: MetricBarProps) {
	const pct = Math.max(0, Math.min(1, fraction)) * 100;
	return (
		<div className={`${BAR_TRACK}${className ? ` ${className}` : ""}`}>
			<div
				className={`h-2.5 rounded-full ${FILL[tone]}`}
				style={{ width: `${pct.toFixed(1)}%` }}
			/>
		</div>
	);
}
