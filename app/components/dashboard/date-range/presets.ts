import type { RangeId } from "~/lib/date-range";

/**
 * The ordered preset list in the date-range popover. Labels only — the ids are
 * the `?range=` values `resolveDateRange` understands. The divider and the
 * "Custom range…" entry are rendered by `PresetMenu`, not listed here.
 */
export interface RangePreset {
	id: Exclude<RangeId, "custom">;
	label: string;
}

export const RANGE_PRESETS: readonly RangePreset[] = [
	{ id: "current-month", label: "This month" },
	{ id: "last-month", label: "Last month" },
	{ id: "last-30-days", label: "Last 30 days" },
	{ id: "3months", label: "Last 3 months" },
	{ id: "6months", label: "Last 6 months" },
	{ id: "12months", label: "Last 12 months" },
	{ id: "year-to-date", label: "Year to date" },
	{ id: "all-time", label: "All time" },
] as const;

/**
 * The date-range trigger's face. The all-time label ("First receipt … — N
 * months") is too long for a button, so it's overridden. Every other preset
 * gets its own name prefixed so the trigger still says what was picked, e.g.
 * "Last month · August 2026". Custom has no `RANGE_PRESETS` entry, so it
 * falls back to its own already-descriptive label.
 */
export function buildRangeButtonLabel(
	rangeParam: string,
	rangeLabel: string,
): string {
	if (rangeParam === "all-time") return "All time";
	const presetLabel = RANGE_PRESETS.find(
		(preset) => preset.id === rangeParam,
	)?.label;
	return presetLabel === undefined
		? rangeLabel
		: `${presetLabel} · ${rangeLabel}`;
}
