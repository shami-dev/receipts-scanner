const currencyFormatters = new Map<string, Intl.NumberFormat>();

export function formatCurrency(
	cents: number,
	currency = "EUR",
	locale = "en-GB",
): string {
	const key = `${locale}:${currency}`;
	let formatter = currencyFormatters.get(key);
	if (!formatter) {
		formatter = new Intl.NumberFormat(locale, { style: "currency", currency });
		currencyFormatters.set(key, formatter);
	}
	return formatter.format(cents / 100);
}

const amountFormatter = new Intl.NumberFormat("en-GB", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

/**
 * "17.57" — an amount without its sign, for a column under a total that
 * already names the currency, as a printed receipt has it.
 */
export function formatAmount(cents: number): string {
	return amountFormatter.format(cents / 100);
}

/**
 * Whole units, no cents — "450 €". For marks that only give a scale, like an
 * axis tick or a reference line's label; any figure a reader adds up or
 * compares against another stays on `formatCurrency`.
 */
export function formatWholeCurrency(
	cents: number,
	currency = "EUR",
	locale = "en-GB",
): string {
	const key = `${locale}:${currency}:whole`;
	let formatter = currencyFormatters.get(key);
	if (!formatter) {
		formatter = new Intl.NumberFormat(locale, {
			style: "currency",
			currency,
			maximumFractionDigits: 0,
		});
		currencyFormatters.set(key, formatter);
	}
	return formatter.format(Math.round(cents / 100));
}

/**
 * A share as printed beside its bar or row: whole percent. A share that would
 * round to 0 or 100 without being either reads `<1%` or `>99%` — a real bar
 * labelled "0%" claims it is not there, and a leader labelled "100%" claims
 * the rest are not.
 */
export function formatShareLabel(percent: number): string {
	if (percent > 0 && percent < 1) return "<1%";
	if (percent > 99 && percent < 100) return ">99%";
	return `${Math.round(percent)}%`;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(
	locale: string,
	options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
	const key = `${locale}:${JSON.stringify(options)}`;
	let formatter = dateFormatters.get(key);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat(locale, options);
		dateFormatters.set(key, formatter);
	}
	return formatter;
}

export function formatDate(
	date: Date,
	locale = "en-GB",
	options: Intl.DateTimeFormatOptions = {},
): string {
	return dateFormatter(locale, options).format(date);
}

/** "3 items" / "1 item" — pluralizes `noun` by appending "s". */
export function describeCount(count: number, noun: string): string {
	return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

/**
 * "Sat, 13 Sept 2026" — the one receipt-date reading used everywhere a
 * transaction date is restated to the user (the receipts list, the receipt
 * detail page, the discard dialog, the review save bar). Takes either a
 * `Date` (already UTC-midnight, as stored) or the first 10 characters of an
 * ISO string, and always reads/prints in UTC so the viewer's timezone can't
 * shift the calendar day. An unparseable string reads back as "no date"
 * rather than the raw input, matching `describeDraftChanges`' fallback.
 * The year is always four digits.
 */
export function formatReceiptDate(
	date: Date | string,
	options: Intl.DateTimeFormatOptions = {},
): string {
	const resolved = typeof date === "string" ? parseIsoDateOnly(date) : date;
	if (!resolved || Number.isNaN(resolved.getTime())) return "no date";
	// `year: "numeric"` prints year 109 as "109"; the year is always four
	// digits here, so a misread year shows as "0109" rather than passing for
	// a shorter, plausible-looking number.
	return dateFormatter("en-GB", {
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
		...options,
	})
		.formatToParts(resolved)
		.map((part) =>
			part.type === "year" ? part.value.padStart(4, "0") : part.value,
		)
		.join("");
}

/**
 * "1–17 Sept 2026" — a compact reading of a date range for the dashboard
 * header. Collapses the shared month/year once both ends fall in it; widens
 * to include the month and/or year on whichever end needs it.
 */
export function formatDateRangeCompact(from: Date, to: Date): string {
	const sameYear = from.getFullYear() === to.getFullYear();
	const sameMonth = sameYear && from.getMonth() === to.getMonth();

	if (sameMonth && from.getDate() === to.getDate()) {
		return formatDate(to, "en-GB", {
			day: "numeric",
			month: "short",
			year: "numeric",
		});
	}

	if (sameMonth) {
		const day = formatDate(from, "en-GB", { day: "numeric" });
		const monthYear = formatDate(to, "en-GB", {
			day: "numeric",
			month: "short",
			year: "numeric",
		});
		return `${day}–${monthYear}`;
	}

	const fromStr = formatDate(from, "en-GB", {
		day: "numeric",
		month: "short",
		year: sameYear ? undefined : "numeric",
	});
	const toStr = formatDate(to, "en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
	return `${fromStr} – ${toStr}`;
}

function parseIsoDateOnly(iso: string): Date | null {
	const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
	if (!y || !m || !d) return null;
	return new Date(Date.UTC(y, m - 1, d));
}
