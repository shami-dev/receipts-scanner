/**
 * Comparing Cloudinary perceptual hashes (pHashes) — a distance, not an
 * equality. A pHash is a 64-bit fingerprint of what an image looks like
 * (`receiptPhash` in `cloudinary.server.ts`), rendered as 16 lowercase hex
 * characters. Two photos of the same receipt re-encoded (HEIC vs JPEG) or
 * mildly re-compressed land a handful of bits apart, never at zero — so
 * "the same receipt" has to mean "close", not "identical".
 *
 * Pure and dependency-free on purpose: this runs on every batch upload
 * (`partitionByNearDuplicate` in `receipt-ingest.server.ts`), so it needs to
 * be trivial to unit-test without a database or Cloudinary in the loop.
 */

/** Popcount of a 4-bit value — used to count differing bits nibble by nibble. */
const POPCOUNT_NIBBLE = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

const HEX_DIGIT = /^[0-9a-f]$/;

/**
 * The number of bits two hex-encoded pHashes differ in.
 *
 * Returns `Infinity` — never throws — for anything that isn't a fair
 * comparison: unequal length, empty input, or a non-hex character. This runs
 * on every upload, often on hashes this module has no control over the shape
 * of (a Cloudinary hiccup, a future format change), and an advisory check
 * taking down the whole batch action over a malformed string would be a far
 * worse failure than just not matching.
 */
export function hammingDistance(a: string, b: string): number {
	if (a.length === 0 || a.length !== b.length) return Number.POSITIVE_INFINITY;

	let distance = 0;
	for (let i = 0; i < a.length; i++) {
		const digitA = a[i].toLowerCase();
		const digitB = b[i].toLowerCase();
		if (!HEX_DIGIT.test(digitA) || !HEX_DIGIT.test(digitB)) {
			return Number.POSITIVE_INFINITY;
		}
		const xor = Number.parseInt(digitA, 16) ^ Number.parseInt(digitB, 16);
		distance += POPCOUNT_NIBBLE[xor];
	}
	return distance;
}

/**
 * The closest candidate to `phash` within `maxDistance`, or `undefined` if
 * none is close enough.
 *
 * Ties go to whichever candidate comes first — callers that care about which
 * one (e.g. "the most recent match") should pass `candidates` pre-sorted, the
 * way `listReceiptPhashes` orders newest first.
 */
export function nearestPhashMatch<T extends { perceptualHash: string }>(
	phash: string,
	candidates: T[],
	maxDistance: number,
): T | undefined {
	let best: T | undefined;
	let bestDistance = Number.POSITIVE_INFINITY;

	for (const candidate of candidates) {
		const distance = hammingDistance(phash, candidate.perceptualHash);
		if (distance <= maxDistance && distance < bestDistance) {
			best = candidate;
			bestDistance = distance;
		}
	}
	return best;
}

/**
 * How close two pHashes must be (out of 64 bits) to treat one upload as a
 * near-duplicate of an already-saved receipt.
 *
 * Deliberately strict. The two ways this can be wrong are not symmetric: a
 * miss just costs the scan the user was already prepared to spend, while a
 * false positive interrupts the primary flow and demands an extra click to
 * override — a "Save" that turns into "wait, is this a duplicate?" is a worse
 * experience than an occasional missed near-duplicate. 6 is a starting point,
 * not a measured constant; retune here if it proves too strict or too loose
 * against real receipts.
 */
export const NEAR_DUPLICATE_MAX_DISTANCE = 6;
