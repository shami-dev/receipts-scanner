import { useState } from "react";
import { DayPicker, type DateRange as RdpDateRange } from "react-day-picker";
import { CaretLeftIcon } from "~/components/icons";
import { toDateParam } from "~/lib/date-range";
import { formatDate } from "~/lib/format";

/**
 * The second view of the date-range popover: a `react-day-picker` range
 * calendar with a "‹ Presets" back link, a From/To summary and Cancel / Apply.
 * Apply hands two `YYYY-MM-DD` strings up; the parent writes the URL.
 */
interface CustomRangePanelProps {
	/** `?from` / `?to` when a custom range is active, else "" — seeds the calendar. */
	initialFrom: string;
	initialTo: string;
	onBack: () => void;
	onCancel: () => void;
	onApply: (from: string, to: string) => void;
}

const SUMMARY_FORMAT: Intl.DateTimeFormatOptions = {
	month: "short",
	day: "numeric",
	year: "numeric",
};

/** Parse a local `YYYY-MM-DD` param into a Date, or undefined if absent/malformed. */
function parseParam(value: string): Date | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return undefined;
	const y = Number(match[1]);
	const m = Number(match[2]);
	const d = Number(match[3]);
	const date = new Date(y, m - 1, d);
	// Reject overflow (e.g. "2026-02-30" rolls to March) so the seeded calendar
	// agrees with `resolveDateRange`, which treats such values as invalid.
	if (
		date.getFullYear() !== y ||
		date.getMonth() !== m - 1 ||
		date.getDate() !== d
	) {
		return undefined;
	}
	return date;
}

function seedRange(from: string, to: string): RdpDateRange | undefined {
	const parsedFrom = parseParam(from);
	if (!parsedFrom) return undefined;
	return { from: parsedFrom, to: parseParam(to) };
}

export function CustomRangePanel({
	initialFrom,
	initialTo,
	onBack,
	onCancel,
	onApply,
}: CustomRangePanelProps) {
	const [range, setRange] = useState<RdpDateRange | undefined>(() =>
		seedRange(initialFrom, initialTo),
	);

	return (
		<div className="flex flex-col gap-3 p-3">
			<button
				type="button"
				data-autofocus
				className="focus-ring flex cursor-pointer items-center gap-1 self-start rounded-field text-primary text-sm"
				onClick={onBack}
			>
				<CaretLeftIcon aria-hidden className="h-3 w-3" />
				Presets
			</button>

			<DayPicker
				mode="range"
				numberOfMonths={1}
				defaultMonth={range?.from}
				selected={range}
				onSelect={setRange}
				disabled={{ after: new Date() }}
			/>

			<p className="text-base-content/70 text-xs">
				{range?.from
					? formatDate(range.from, "en-US", SUMMARY_FORMAT)
					: "Pick a start date"}
				{" – "}
				{range?.to
					? formatDate(range.to, "en-US", SUMMARY_FORMAT)
					: "pick an end date"}
			</p>

			<div className="flex justify-end gap-2">
				<button
					type="button"
					className="btn btn-ghost btn-sm"
					onClick={onCancel}
				>
					Cancel
				</button>
				<button
					type="button"
					className="btn btn-primary btn-sm"
					disabled={!range?.from || !range?.to}
					onClick={() => {
						if (range?.from && range?.to) {
							onApply(toDateParam(range.from), toDateParam(range.to));
						}
					}}
				>
					Apply
				</button>
			</div>
		</div>
	);
}
