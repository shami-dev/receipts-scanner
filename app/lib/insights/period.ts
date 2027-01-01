/**
 * The periods the dashboard opens: a month ("2026-12") or a year ("2026").
 *
 * Every date here is a day number: whole days since 1970, in UTC, which is how
 * a receipt's date is stored.
 */

const DAY_MS = 86_400_000;

export const MONTH_NAMES = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
] as const;

/** "Dec", and "Sept" as British dates have it. */
export const shortMonth = (month: number): string =>
	month === 8 ? "Sept" : MONTH_NAMES[month].slice(0, 3);

export const dayOf = (date: Date): number =>
	Math.floor(date.getTime() / DAY_MS);

/** Day number of the first of a month; a month past December runs on. */
export const firstDay = (year: number, month: number): number =>
	Date.UTC(year, month, 1) / DAY_MS;

const utc = (day: number) => new Date(day * DAY_MS);
export const dayOfMonth = (day: number): number => utc(day).getUTCDate();
export const monthOf = (day: number): number => utc(day).getUTCMonth();
export const yearOf = (day: number): number => utc(day).getUTCFullYear();
/** Monday is 0. */
export const weekdayOf = (day: number): number =>
	(utc(day).getUTCDay() + 6) % 7;
export const mondayOf = (day: number): number => day - weekdayOf(day);

/** "29 Dec" */
export const dayMonth = (day: number): string =>
	`${dayOfMonth(day)} ${shortMonth(monthOf(day))}`;

export const monthKey = (year: number, month: number): string =>
	`${year}-${String(month + 1).padStart(2, "0")}`;
export const monthKeyOf = (day: number): string =>
	monthKey(yearOf(day), monthOf(day));

/** "2026-12-28" */
export const isoDate = (day: number): string =>
	utc(day).toISOString().slice(0, 10);

export interface Period {
	key: string;
	isYear: boolean;
	year: number;
	/** 0–11, and 0 for a year. */
	month: number;
	/** First and last day, whether or not it is over. */
	from: number;
	to: number;
}

/** The period a key names, or null for anything that isn't one. */
export function readPeriod(key: string | null | undefined): Period | null {
	const match = /^(\d{4})(?:-(0[1-9]|1[0-2]))?$/.exec(key ?? "");
	if (!match) return null;
	const year = Number(match[1]);
	const isYear = match[2] === undefined;
	const month = isYear ? 0 : Number(match[2]) - 1;
	return {
		key: match[0],
		isYear,
		year,
		month,
		from: firstDay(year, month),
		to: firstDay(isYear ? year + 1 : year, isYear ? 0 : month + 1) - 1,
	};
}

/** "2026", "December", or "December 2025" when it isn't this year's. */
export function periodName(key: string, today: number): string {
	const period = readPeriod(key);
	if (!period) return "";
	if (period.isYear) return key;
	const name = MONTH_NAMES[period.month];
	return period.year === yearOf(today) ? name : `${name} ${period.year}`;
}

/** What the period button says: "This month", "Last year", "Earlier". */
export function periodAge(key: string, today: number): string {
	const period = readPeriod(key);
	if (!period) return "";
	const ago = period.isYear
		? yearOf(today) - period.year
		: (yearOf(today) - period.year) * 12 + monthOf(today) - period.month;
	const unit = period.isYear ? "year" : "month";
	if (ago === 0) return `This ${unit}`;
	if (ago === 1) return `Last ${unit}`;
	return ago > 0 ? "Earlier" : "Later";
}

export const yearsOf = (months: readonly string[]): string[] => [
	...new Set(months.map((key) => key.slice(0, 4))),
];

/**
 * The period to open with nothing picked: the latest month with receipts. A
 * date misread into the future doesn't count while there is anything else.
 */
export function latestMonth(
	months: readonly string[],
	today: number,
): string | undefined {
	const thisMonth = monthKeyOf(today);
	return months.filter((key) => key <= thisMonth).at(-1) ?? months.at(-1);
}

/**
 * Where to go from a period with no receipts: the last one of its kind before
 * it, or the first one after.
 */
export function nearestPeriod(key: string, months: readonly string[]): string {
	const keys = key.length === 4 ? yearsOf(months) : months;
	return keys.filter((other) => other < key).at(-1) ?? keys[0] ?? key;
}
