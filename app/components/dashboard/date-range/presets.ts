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
 * months") is too long for a button, so it's overridden, and so are
 * current-month's and last-month's ("This month · September 2026", "Last
 * month · August 2026" both ran long and wrapped on mobile) — all three just
 * show the preset's own name. For any other preset whose resolved label
 * names an actual window (e.g. a would-be "3 months · Jun–Aug 2026"), the
 * preset's own name is prefixed so the trigger still says what was picked.
 * Most presets resolve to their own name verbatim ("last-30-days" → "Last 30
 * days"), so prefixing there would just repeat it — skipped whenever the two
 * already match. Custom has no `RANGE_PRESETS` entry, so it falls back to
 * its own already-descriptive label.
 */
const RANGE_IDS_WITHOUT_RESOLVED_LABEL: ReadonlySet<string> = new Set([
	"all-time",
	"current-month",
	"last-month",
]);

export function buildRangeButtonLabel(
	rangeParam: string,
	rangeLabel: string,
): string {
	const presetLabel = RANGE_PRESETS.find(
		(preset) => preset.id === rangeParam,
	)?.label;
	if (presetLabel === undefined) return rangeLabel;
	if (RANGE_IDS_WITHOUT_RESOLVED_LABEL.has(rangeParam)) return presetLabel;
	return presetLabel === rangeLabel
		? rangeLabel
		: `${presetLabel} · ${rangeLabel}`;
}
