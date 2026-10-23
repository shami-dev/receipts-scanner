import { useState } from "react";
import { DayPicker, type DateRange as RdpDateRange } from "react-day-picker";
import { Form } from "react-router";
import { CaretLeftIcon } from "~/components/icons";
import { toDateParam } from "~/lib/date-range";
import { formatDate } from "~/lib/format";
import { MIN_TRANSACTION_YEAR } from "~/lib/review-date-plausibility";

/**
 * The second view of the date-range popover: a `react-day-picker` range
 * calendar with a "‹ Presets" back link, a From/To summary and Cancel /
 * Apply. Apply is a GET-form submit — `range=custom` plus the picked
 * `from`/`to` land as hidden fields alongside the rest of the page's query.
 */
interface CustomRangePanelProps {
	/** `?from` / `?to` when a custom range is active, else "" — seeds the calendar. */
	initialFrom: string;
	initialTo: string;
	/** The page's current params with `range`/`from`/`to` stripped — carried as hidden fields. */
	hiddenParams: URLSearchParams;
	onBack: () => void;
	onCancel: () => void;
	/** Runs on submit, ahead of the form's own navigation — closes the popover. */
	onNavigate: () => void;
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
	hiddenParams,
	onBack,
	onCancel,
	onNavigate,
}: CustomRangePanelProps) {
	const [range, setRange] = useState<RdpDateRange | undefined>(() =>
		seedRange(initialFrom, initialTo),
	);

	return (
		<Form
			method="get"
			replace
			className="flex flex-col gap-3 p-3"
			onSubmit={onNavigate}
		>
			{[...hiddenParams].map(([name, value]) => (
				<input
					key={`${name}=${value}`}
					type="hidden"
					name={name}
					value={value}
				/>
			))}
			<input type="hidden" name="range" value="custom" />
			<input
				type="hidden"
				name="from"
				value={range?.from ? toDateParam(range.from) : ""}
			/>
			<input
				type="hidden"
				name="to"
				value={range?.to ? toDateParam(range.to) : ""}
			/>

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
				startMonth={new Date(MIN_TRANSACTION_YEAR, 0)}
				endMonth={new Date()}
			/>

			<p className="text-base-content/70 text-xs">
				{range?.from
					? formatDate(range.from, "en-GB", SUMMARY_FORMAT)
					: "Pick a start date"}
				{" – "}
				{range?.to
					? formatDate(range.to, "en-GB", SUMMARY_FORMAT)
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
					type="submit"
					className="btn btn-primary btn-sm"
					disabled={!range?.from || !range?.to}
				>
					Apply
				</button>
			</div>
		</Form>
	);
}
