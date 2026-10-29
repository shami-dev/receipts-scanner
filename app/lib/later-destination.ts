/** Where a parked review goes when no usable destination came with it. */
export const LATER_FALLBACK = "/to-review";

/**
 * Where a review parked from the leave dialog goes: the page the blocked
 * navigation was heading to, as long as it is on this site. The value is the
 * browser's, so it is resolved against a stand-in origin rather than
 * pattern-matched: `//host`, `/\host`, and a tab or newline smuggled in
 * front of one (which browsers strip from a `Location` header) all resolve
 * to another origin and fall back to To review.
 */
export function laterDestination(to: unknown): string {
	if (typeof to !== "string" || !to.startsWith("/")) return LATER_FALLBACK;
	const base = "http://same-origin.invalid";
	let url: URL;
	try {
		url = new URL(to, base);
	} catch {
		return LATER_FALLBACK;
	}
	if (url.origin !== base) return LATER_FALLBACK;
	return url.pathname + url.search + url.hash;
}
