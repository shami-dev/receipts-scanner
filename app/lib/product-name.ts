/**
 * Layer 0 of entity resolution: a deterministic, free normalisation of the
 * product string a receipt prints.
 *
 * The same product is printed differently by every store, and often
 * differently by the same store on two visits — `BANANA`, `Banana kg` and
 * `BATATA-DOCE ROXA` / `Batata doce roxa` are the same things twice. Layer 0
 * collapses the differences that are certainly *not* part of the product's
 * identity — accents, case, punctuation, spacing, and how a pack size is
 * spelled — and stops there. No stemming, no stopword removal, no fuzzy
 * matching: those are later layers, and a false merge here is expensive
 * because the losing spelling is never written down. `persistExtractedReceipts`
 * writes nothing but the item when a line agrees with its alias, so a merged
 * line leaves behind no `products` row and no raw name of its own to split
 * back out later.
 *
 * The output is a lookup key, never a display string. `products.rawName` keeps
 * the receipt's own wording; this only decides which `products` row a line
 * belongs to.
 *
 * The input is always raw receipt text. Re-normalising a key this function
 * produced returns it unchanged, with one documented exception: punctuation
 * between a number and a unit hides the pair from the pack-size pass, which
 * runs first, and collapsing that punctuation makes them adjacent afterwards.
 * `QUEIJO 45% MG` — a fat percentage, not a size — keys as `QUEIJO 45 MG`, and
 * normalising *that* would read it as 45 milligrams. Both spellings of the
 * percentage reach the same key, so nothing splits; the pass is simply not run
 * twice, on purpose.
 *
 * Three rules that are narrower than they first look, and why:
 *
 * - **A pack size is canonicalised, not removed.** `250 G` and `1 KG` of the
 *   same coffee are different products at different prices, so erasing the
 *   number would merge two SKUs irreversibly and quietly mix pack sizes into
 *   every per-product total. Converting each size to one base unit instead
 *   collapses the spellings that *are* interchangeable — `500 G`, `500G`,
 *   `500GR` and `0,5 KG` all become `500G` — while keeping the sizes apart.
 * - **A bare trailing unit is removed, but only `KG`.** `ALHO SECO KG` and
 *   `PEPINO KG` are weighed goods whose unit column leaked into the name;
 *   there is no quantity attached for it to qualify. A bare trailing `G` or
 *   `L` is ambiguous in a way `KG` is not — `12 OVOS CLASSE L` is an egg size,
 *   not a litre — so those stay.
 * - **Tax markers are not stripped.** They vary in position by store — suffix
 *   at Lidl, prefix at Auchan, parenthesised prefix at Continente — but the
 *   extraction contract already treats them as a column and keeps them out of
 *   `rawName`, so there is nothing left here to strip, and a rule that removed
 *   trailing single letters would eat the egg size above.
 */

/**
 * Unit spellings, each mapped to a base unit and the multiple of it that one
 * of them is worth. Receipts use the abbreviation, its plural, and a handful
 * of Portuguese longhands, with or without a space after the number.
 *
 * Each dimension's base is its *smallest* unit — milligrams, not grams — so
 * that every size a receipt can print is a whole number of them. A key like
 * `500000MG` is unlovely, but it is punctuation-free by construction, which a
 * key of `0.25G` is not: the punctuation pass would break that one into two
 * tokens and undo the very merge this function exists to make.
 */
const UNITS: Record<string, { base: string; factor: number }> = {
	KG: { base: "MG", factor: 1_000_000 },
	KGS: { base: "MG", factor: 1_000_000 },
	G: { base: "MG", factor: 1_000 },
	GR: { base: "MG", factor: 1_000 },
	GRS: { base: "MG", factor: 1_000 },
	GRAMAS: { base: "MG", factor: 1_000 },
	MG: { base: "MG", factor: 1 },
	L: { base: "ML", factor: 1_000 },
	LT: { base: "ML", factor: 1_000 },
	LTS: { base: "ML", factor: 1_000 },
	DL: { base: "ML", factor: 100 },
	CL: { base: "ML", factor: 10 },
	ML: { base: "ML", factor: 1 },
	CC: { base: "ML", factor: 1 },
	UN: { base: "UN", factor: 1 },
	UND: { base: "UN", factor: 1 },
	UNI: { base: "UN", factor: 1 },
	UNID: { base: "UN", factor: 1 },
	UNIDADE: { base: "UN", factor: 1 },
	UNIDADES: { base: "UN", factor: 1 },
	PC: { base: "UN", factor: 1 },
	PCS: { base: "UN", factor: 1 },
};

/**
 * A quantity: an integer or decimal (receipts print `0,5` as often as `0.5`),
 * optionally written over a second number — which is a fraction in `1/2 L` and
 * a pack ratio in `670/370G`, told apart below.
 */
const QUANTITY = String.raw`(\d+(?:[.,]\d+)?)(?:\s*/\s*(\d+(?:[.,]\d+)?))?`;

/**
 * A quantity immediately followed by a unit, bounded on both sides by anything
 * that is not a letter or a digit. Enumerating the punctuation instead would
 * miss a size that a promo marker happens to touch (`1L*`, `[1L]`), and since
 * this pass runs before punctuation is collapsed — it has to, or `0,5 KG`
 * would already have lost its decimal comma — a size missed here is never
 * reconsidered, which is a false split.
 *
 * A letter never bounds a size, which is what keeps the `250` of `S/SAL250`
 * from being read as a quantity. The single exception is a multipack's `X`,
 * and only with a digit on its far side: `6X33CL` is six bottles, while `MAX`,
 * `BOX`, `INOX` and `LATEX` are words that happen to end in one.
 *
 * The leading `(?<!\d[.,])` refuses to start a match on the fractional half of
 * a decimal. Without it `AGUA1,5L`, whose name runs into its number, would
 * match at the `5` and be assigned a five-litre size that the receipt never
 * printed — a wrong size is worse than an unrecognised one.
 */
const PACK_SIZE = new RegExp(
	String.raw`(?<=^|[^\p{L}\p{N}]|\d\s*X\s*)(?<!\d[.,])${QUANTITY}\s*(${Object.keys(UNITS).join("|")})(?=$|[^\p{L}\p{N}]|X\s*\d)`,
	"giu",
);

/**
 * A multipack's multiplier, so `6X33CL` and `6 x 33 cl` reach the same key
 * once their pack size has been canonicalised. Only between two digits — the
 * `X4` some stores append to a name is not a multiplier of anything here.
 */
const MULTIPLIER = /(\d)\s*X\s*(?=\d)/g;

/** A weighed good's unit, left in the name by the store's own layout. */
const TRAILING_BARE_KG = /(?<=^|[\s.,;:/(-])KGS?$/;

/** Everything that is not a letter, a digit or a space. */
const PUNCTUATION = /[^\p{L}\p{N}]+/gu;

/**
 * Uppercase, unaccented, punctuation-free form of a receipt's product string,
 * with every pack size rewritten in one base unit.
 *
 * Returns `""` only for input that holds no letters or digits at all —
 * `persistExtractedReceipts` skips the cascade for those rather than keying on it.
 */
export function normalizeProductName(rawName: string): string {
	// Decompose, then drop the combining marks: `Pêssego` and `Pessego` are the
	// same product, and only one of them survives a thermal printer.
	const unaccented = rawName
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.normalize("NFC")
		.toUpperCase();

	const canonicalSizes = unaccented.replace(
		PACK_SIZE,
		(match, first: string, second: string | undefined, unit: string) =>
			` ${canonicalPackSize(first, second, unit) ?? match} `,
	);

	// Applied once punctuation is gone, so that `NOZ BIO - KG` has reached
	// `NOZ BIO KG` before the trailing unit is looked for.
	const collapsed = collapse(canonicalSizes).replace(MULTIPLIER, "$1X");
	return collapse(collapsed.replace(TRAILING_BARE_KG, " "));
}

/**
 * `500 G`, `0,5 KG` and `500GR` as one token; `null` only for a number no
 * receipt can print — one so long it exceeds exact integer arithmetic — which
 * leaves the original text in place.
 *
 * Two numbers over a slash are read as a fraction only when the first is
 * smaller — `1/2 L` is half a litre. Otherwise they are a pack's two printed
 * weights (`670/370G` is a jar's gross and drained mass), and the leading one
 * is the size.
 */
function canonicalPackSize(
	first: string,
	second: string | undefined,
	unit: string,
): string | null {
	const numerator = Number(first.replace(",", "."));
	const denominator =
		second === undefined ? undefined : Number(second.replace(",", "."));

	const amount =
		denominator !== undefined && denominator > numerator && denominator !== 0
			? numerator / denominator
			: numerator;

	const { base, factor } = UNITS[unit.toUpperCase()];

	// Rounding to a whole number of the base unit is what makes the key exact:
	// `0,33 L` is 330.00000000000006 millilitres in binary floating point, and
	// `330 ML` is 330, and the two have to reach the same key.
	//
	// A result of `0` is kept rather than rejected. Nothing edible is sold by
	// the half-milligram, so the merge it causes is between sizes that do not
	// exist — whereas rejecting it would put the original text back, decimal
	// separator included, for the punctuation pass to split into a *different*
	// key than the same size written without a space would reach.
	const inBaseUnit = Math.round(amount * factor);

	// Anything past exact integer arithmetic would render in exponential
	// notation, whose `e+` is punctuation this function promises not to emit.
	if (!Number.isSafeInteger(inBaseUnit) || inBaseUnit < 0) return null;

	return `${inBaseUnit}${base}`;
}

function collapse(value: string): string {
	return value.replace(PUNCTUATION, " ").trim().replace(/\s+/g, " ");
}
