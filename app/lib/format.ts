const currencyFormatters = new Map<string, Intl.NumberFormat>();

export function formatCurrency(
	cents: number,
	currency = "EUR",
	locale = "de-DE",
): string {
	const key = `${locale}:${currency}`;
	let formatter = currencyFormatters.get(key);
	if (!formatter) {
		formatter = new Intl.NumberFormat(locale, { style: "currency", currency });
		currencyFormatters.set(key, formatter);
	}
	return formatter.format(cents / 100);
}

/**
 * Whole units, no cents — "450 €". For marks that only give a scale, like an
 * axis tick or a reference line's label; any figure a reader adds up or
 * compares against another stays on `formatCurrency`.
 */
export function formatWholeCurrency(
	cents: number,
	currency = "EUR",
	locale = "de-DE",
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

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatDate(
	date: Date,
	locale = "de-DE",
	options: Intl.DateTimeFormatOptions = {},
): string {
	const key = `${locale}:${JSON.stringify(options)}`;
	let formatter = dateFormatters.get(key);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat(locale, options);
		dateFormatters.set(key, formatter);
	}
	return formatter.format(date);
}

/**
 * "27. Aug., 20:14" — a day-and-time stamp, for "when the scan happened" /
 * "when you uploaded". Pins the timezone so the server (UTC on Vercel) and the
 * browser render the same string and hydration does not mismatch.
 */
export function formatDayTime(date: Date, timeZone = "Europe/Berlin"): string {
	const day = formatDate(date, "de-DE", {
		day: "numeric",
		month: "short",
		timeZone,
	});
	const time = formatDate(date, "de-DE", {
		hour: "2-digit",
		minute: "2-digit",
		timeZone,
	});
	return `${day}, ${time}`;
}
