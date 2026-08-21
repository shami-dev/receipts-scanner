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

export function getPreviousCalendarMonthRange(now: Date): DateRange {
	const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
	const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1);
	const firstOfPrevMonth = new Date(
		lastOfPrevMonth.getFullYear(),
		lastOfPrevMonth.getMonth(),
		1,
	);
	const from = startOfDay(firstOfPrevMonth);
	const to = endOfDay(lastOfPrevMonth);
	const label = firstOfPrevMonth.toLocaleDateString("en-US", {
		month: "long",
		year: "numeric",
	});
	return { from, to, label };
}

export function getYearToDateRange(now: Date): { from: Date; to: Date } {
	const firstOfJan = new Date(now.getFullYear(), 0, 1);
	const from = startOfDay(firstOfJan);
	const to = endOfDay(now);
	return { from, to };
}

export function resolveDateRange(
	rangeParam: string,
	fromParam: string,
	toParam: string,
	now: Date,
): DateRange {
	const todayEnd = endOfDay(now);

	switch (rangeParam) {
		case "current-month":
			return getCurrentMonthRange(now);
		case "month":
			return getPreviousCalendarMonthRange(now);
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
		case "6months": {
			const d = new Date(now);
			d.setDate(d.getDate() - 180);
			return { from: startOfDay(d), to: todayEnd, label: "Last 6 months" };
		}
		case "year": {
			const d = new Date(now);
			d.setDate(d.getDate() - 365);
			return { from: startOfDay(d), to: todayEnd, label: "Last year" };
		}
		default:
			return getCurrentMonthRange(now);
	}
}
