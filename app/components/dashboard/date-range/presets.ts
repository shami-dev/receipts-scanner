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
