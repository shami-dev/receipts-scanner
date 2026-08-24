/**
 * Name comparison for line alignment and for the `rawName` verdict.
 *
 * Two rules from bench/README.md are mechanized here:
 *
 * - **Prefix tolerance.** A rendered page and its own PDF text layer can
 *   disagree: `lidl-A` clips item 1 to `SNACK DE BATATA ORIG` while the text
 *   layer holds `SNACK DE BATATA ORIGINAL`. Both readings are correct, so a
 *   vision model is not penalised for the PDF's own layout bug.
 * - **Verbatim otherwise.** Typos the receipt itself prints (`arroz millket`)
 *   are gold; "fixing" them is a misread, not a normalisation.
 *
 * Normalisation therefore stays deliberately shallow — case, diacritics,
 * separator punctuation and whitespace only. It does not stem, reorder or
 * drop tokens: that is entity resolution (Bench B), and doing it here would
 * hide exactly the reading errors Bench A exists to count.
 */

/** Separator-ish characters that carry no reading signal, collapsed to one space. */
const SEPARATORS = /[\s.,;:/\\_|-]+/gu;

export function normalizeName(name: string): string {
	return name
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(SEPARATORS, " ")
		.trim()
		.toUpperCase();
}

/**
 * A truncated name is only accepted as a prefix when there is enough of it
 * left to be a real identification. Both guards matter: the absolute floor
 * stops `PRO` matching `PRODUTO ALFA`, and the ratio stops a 6-character
 * fragment matching a 30-character name. Render truncation in the corpus
 * clips a character or two (20 of 24 chars = 0.83), nowhere near this floor.
 */
export const MIN_PREFIX_CHARS = 6;
export const MIN_PREFIX_RATIO = 0.6;

function isTolerablePrefix(shorter: string, longer: string): boolean {
	if (shorter.length < MIN_PREFIX_CHARS) return false;
	if (shorter.length < longer.length * MIN_PREFIX_RATIO) return false;
	return longer.startsWith(shorter);
}

/** True when `a` and `b` are the same name, allowing render truncation either way. */
export function namesMatch(a: string, b: string): boolean {
	const left = normalizeName(a);
	const right = normalizeName(b);
	if (left === right) return true;
	return left.length <= right.length
		? isTolerablePrefix(left, right)
		: isTolerablePrefix(right, left);
}

/**
 * Levenshtein distance, two-row DP. Receipt line names are short (< 60
 * chars) and n <= 30 per receipt, so the O(len^2) cost is irrelevant here
 * and a dependency would not be.
 */
export function levenshtein(a: string, b: string): number {
	if (a === b) return 0;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;

	let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
	let current = new Array<number>(b.length + 1);

	for (let i = 1; i <= a.length; i++) {
		current[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
			const deletion = previous[j] + 1;
			const insertion = current[j - 1] + 1;
			current[j] = Math.min(substitution, deletion, insertion);
		}
		[previous, current] = [current, previous];
	}
	return previous[b.length];
}

/**
 * 0..1 similarity used to build the alignment cost matrix — *not* the
 * verdict. An exact match scores strictly above a tolerated truncation so
 * that when both are available, the exact one wins the assignment.
 */
export function nameSimilarity(a: string, b: string): number {
	const left = normalizeName(a);
	const right = normalizeName(b);
	if (left === right) return 1;
	if (namesMatch(a, b)) return 0.95;
	const longest = Math.max(left.length, right.length);
	if (longest === 0) return 1;
	return Math.max(0, 1 - levenshtein(left, right) / longest);
}
