import { type PrintHabit, printHabitOf } from "~/lib/photo-follow";

/**
 * How each store prints its receipts, as put right on this device by dragging
 * a photo into place. The store's next receipt starts from there. Not worth a
 * place on the server: it is a few numbers that the next drag sets again.
 */
const PREFIX = "print-habit:";

const isShare = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 50;

export function readPrintHabit(chainKey: string): PrintHabit {
	const known = printHabitOf(chainKey);
	try {
		const kept: unknown = JSON.parse(
			localStorage.getItem(PREFIX + chainKey) ?? "null",
		);
		if (typeof kept !== "object" || kept === null) return known;
		if (!("head" in kept) || !("pitch" in kept)) return known;
		const { head, pitch } = kept;
		return isShare(head) && isShare(pitch) && pitch > 0
			? { head, pitch, isKnown: true }
			: known;
	} catch {
		// Storage is switched off, or holds something else.
		return known;
	}
}

export function keepPrintHabit(
	chainKey: string,
	{ head, pitch, isKnown }: PrintHabit,
): void {
	if (!isKnown) return;
	try {
		localStorage.setItem(PREFIX + chainKey, JSON.stringify({ head, pitch }));
	} catch {
		// Full or switched off. It holds until the page is left.
	}
}
