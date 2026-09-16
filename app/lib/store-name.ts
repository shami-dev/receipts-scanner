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
 * Still needed alongside `canonicalStoreName`: it also folds accents, and it is
 * what matches a row written before `canonicalStoreName` existed.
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

/**
 * The display/storage casing for a store name: uppercase, like the receipt
 * header it was read from. Applied where a store name is first captured from
 * a scan (`createReceiptDraft`) and again where it is persisted
 * (`findOrCreateStore`), so `stores.name` is uppercase regardless of which
 * casing the model or a manual correction used.
 *
 * The trailing `normalize("NFC")` guards against a model output in
 * decomposed (NFD) form — `toUpperCase` uppercases the base letter but leaves
 * a combining accent mark as-is, and SQL's `GROUP BY`/`=` compare bytes, not
 * grapheme-equivalence, so two visually-identical names in different forms
 * would otherwise stay split.
 */
export function canonicalStoreName(name: string): string {
	return name.trim().toUpperCase().normalize("NFC");
}
