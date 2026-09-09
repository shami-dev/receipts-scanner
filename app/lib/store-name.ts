/**
 * A store name reduced to a match key: the same letters, with case and accents
 * folded, whitespace tidied, and leading/trailing punctuation dropped. Interior
 * punctuation and branch suffixes stay in, so `Pingo Doce` and
 * `Pingo Doce - Loja 421` remain distinct keys here — folding those onto one
 * chain is `chainOf`'s job (`store-chain.ts`), for the spend-by-chain rollup.
 * The two normalisers are deliberately separate: this one decides which
 * `stores` row a receipt belongs to and must not merge real branches, while
 * `chainOf` is a display-time rollup that may.
 *
 * Exists because a receipt header is printed in all caps and the model
 * title-cases it inconsistently between scans, while SQLite's `lower()` has no
 * Unicode table — so `MINIPREÇO` and `Minipreço` would otherwise resolve to two
 * `stores` rows, splitting the dashboard's spend-by-store and defeating
 * `findPossibleDuplicateReceipt`. Applied to both sides of every store-name
 * comparison in `receipts.server.ts`.
 *
 * Returns `""` for a name with no letters or digits (the shared schema admits a
 * blank one); callers treat an empty key as "no usable name to match on".
 *
 * Never a display string: `stores.name` keeps the first spelling that was seen.
 */
export function normalizeStoreName(name: string): string {
	return name
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.normalize("NFC")
		.replace(/\s+/g, " ")
		.replace(/^[^\p{L}\p{N}]+/u, "")
		.replace(/[^\p{L}\p{N}]+$/u, "")
		.toLowerCase();
}
