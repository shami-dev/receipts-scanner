export interface DateRange {
	from: Date;
	to: Date;
	label: string;
}

export function startOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function endOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function getCurrentMonthRange(now: Date): DateRange {
	const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
	const from = startOfDay(firstOfThisMonth);
	const to = endOfDay(now);
	const label = now.toLocaleDateString("en-US", {
		month: "long",
		year: "numeric",
	});
	return { from, to, label };
}

/**
 * The trailing window of `months` calendar months, ending today — 3/6/12
 * months on the dashboard's period tabs. `months = 1` is the same window as
 * `getCurrentMonthRange`.
 */
export function getTrailingMonthsRange(
	now: Date,
	months: number,
	label: string,
): DateRange {
	const firstOfWindow = new Date(
		now.getFullYear(),
		now.getMonth() - (months - 1),
		1,
	);
	const from = startOfDay(firstOfWindow);
	const to = endOfDay(now);
	return { from, to, label };
}

export function getYearToDateRange(now: Date): { from: Date; to: Date } {
	const firstOfJan = new Date(now.getFullYear(), 0, 1);
	const from = startOfDay(firstOfJan);
	const to = endOfDay(now);
	return { from, to };
}

/**
 * Whole calendar months a range touches, inclusive of both ends — Aug 21 to
 * Aug 21 is 1, Jun 1 to Aug 21 is 3. Floored at 1 so an empty or same-month
 * range never divides a total by zero.
 */
export function monthsInRange(from: Date, to: Date): number {
	const months =
		(to.getFullYear() - from.getFullYear()) * 12 +
		(to.getMonth() - from.getMonth()) +
		1;
	return Math.max(1, months);
}

/**
 * The "All time" period tab. `firstReceiptDate` comes from the database (the
 * earliest receipt on record) — `null` when the user has none yet, in which
 * case this falls back to a window with nothing in it rather than the whole
 * Unix epoch.
 */
export function getAllTimeRange(
	firstReceiptDate: Date | null,
	now: Date,
): DateRange {
	if (firstReceiptDate === null) {
		return { from: startOfDay(now), to: endOfDay(now), label: "All time" };
	}
	const from = startOfDay(firstReceiptDate);
	const to = endOfDay(now);
	const months = monthsInRange(from, to);
	const fromLabel = from.toLocaleDateString("en-US", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
	const label = `First receipt ${fromLabel} — ${months} month${months === 1 ? "" : "s"}`;
	return { from, to, label };
}

/**
 * A single date's calendar month as a `YYYY-MM` key, in local time — the same
 * frame every other helper here works in. This is the bucket key the monthly
 * trend groups receipts by.
 */
export function monthKeyOf(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Every calendar month a range touches, as ascending `YYYY-MM` keys, both ends
 * inclusive — the monthly trend's x-axis. Months with no receipts are still
 * listed so the chart has no invisible gaps. Aug 2026 to Aug 2026 is
 * `["2026-08"]`; Nov 2025 to Feb 2026 is four keys.
 */
export function monthKeysInRange(from: Date, to: Date): string[] {
	const keys: string[] = [];
	const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
	const end = new Date(to.getFullYear(), to.getMonth(), 1);
	while (cursor <= end) {
		keys.push(monthKeyOf(cursor));
		cursor.setMonth(cursor.getMonth() + 1);
	}
	return keys;
}

export function resolveDateRange(
	rangeParam: string,
	fromParam: string,
	toParam: string,
	now: Date,
): DateRange {
	switch (rangeParam) {
		case "current-month":
			return getCurrentMonthRange(now);
		case "3months":
			return getTrailingMonthsRange(now, 3, "Last 3 months");
		case "6months":
			return getTrailingMonthsRange(now, 6, "Last 6 months");
		case "12months":
			return getTrailingMonthsRange(now, 12, "Last 12 months");
		case "custom": {
			const fromParsed = fromParam ? Date.parse(`${fromParam}T00:00:00`) : NaN;
			const toParsed = toParam ? Date.parse(`${toParam}T00:00:00`) : NaN;
			if (
				Number.isNaN(fromParsed) ||
				Number.isNaN(toParsed) ||
				fromParsed > toParsed
			) {
				return getCurrentMonthRange(now);
			}
			const from = startOfDay(new Date(fromParsed));
			const to = endOfDay(new Date(toParsed));
			const label = `${from.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} – ${to.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
			return { from, to, label };
		}
		default:
			return getCurrentMonthRange(now);
	}
}
