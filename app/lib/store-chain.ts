/**
 * "By store" — folding a period's store rows onto the retail chain behind each
 * one, and the trip economics that fall out of it.
 *
 * The store name is a field the user confirms at review (`review-details-panel`),
 * so five LIDL branches are already five `stores` rows carrying one name and
 * grouping by that name is most of the way to a chain grouping. What is left
 * is legacy noise — `PINGO DOCE - LOJA 0421`, `CONTINENTE BOM DIA BENFICA` — and
 * that is what `chainOf` normalises away, at read time, with no migration.
 *
 * Some receipts never print the chain where a store name goes: it's a logo, and
 * the first line of text is the branch — `CBD BOM SUCESSO` for a Continente Bom
 * Dia, `BOAVISTA` for a Pingo Doce. Those receipts also print the company's
 * registered office, which is what gets saved as the address, so `chainOf`
 * reads the address too. See `CHAIN_OFFICES`.
 *
 * An unmatched name keeps *itself* rather than being thrown away: a name the map
 * does not know is still a real place the household shopped. Only the long tail
 * of small independents collapses into one muted "Independent / other" row, so
 * the list stays short without pretending a corner shop is a chain.
 */

import { normalizeStoreName } from "~/lib/store-name";

/** Uppercase, unaccented, punctuation-as-space, space-collapsed — the form the
 *  chain needles are written in and matched against. */
function normalize(name: string): string {
	return name
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.normalize("NFC")
		.toUpperCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim()
		.replace(/\s+/g, " ");
}

/**
 * Each chain's canonical display name and the token sequences that identify it.
 * A needle matches only as a run of whole tokens, so `SPAR` does not fire on
 * `SPARTA` and `DIA` is left out entirely (it hides in too many words) — the
 * cost of a miss is one row keeping its own name, which is acceptable; a false
 * merge is not.
 */
const CHAIN_PATTERNS: ReadonlyArray<readonly [string, readonly string[]]> = [
	["CONTINENTE", ["CONTINENTE", "MODELO"]],
	["PINGO DOCE", ["PINGO DOCE"]],
	["LIDL", ["LIDL"]],
	["AUCHAN", ["AUCHAN", "JUMBO"]],
	// "ECOMARCHE" (Écomarché) is a distinct Intermarché fascia, not subsumed by
	// the "INTERMARCHE" needle — one token each, matched as whole tokens.
	["INTERMARCHÉ", ["INTERMARCHE", "ECOMARCHE"]],
	["MINIPREÇO", ["MINIPRECO"]],
	["MERCADONA", ["MERCADONA"]],
	["FROIZ", ["FROIZ"]],
	["ALDI", ["ALDI"]],
	["EL CORTE INGLÉS", ["CORTE INGLES"]],
	["RECHEIO", ["RECHEIO"]],
	["MAKRO", ["MAKRO"]],
	["SPAR", ["SPAR", "EUROSPAR"]],
	["AMANHECER", ["AMANHECER"]],
	["MEU SUPER", ["MEU SUPER"]],
	["COVIRAN", ["COVIRAN"]],
	["CELEIRO", ["CELEIRO"]],
	["GO NATURAL", ["GO NATURAL"]],
];

/**
 * Chains whose receipts print the company's registered office, which then
 * stands in for a chain name the store name lacks. Nothing in a bare `BOAVISTA`
 * says which chain it is — it is a place, and other shops carry it too — but
 * the office beside it does.
 *
 * `address` runs against the normalised address padded with spaces, and asks
 * for the street, the door number and the postcode together: another shop on
 * the same street, or a misread address, stays unmatched.
 *
 * `sisterBrands` are the group's other shops, whose receipts can print the same
 * office. They are their own stores, not branches of the chain, so a name
 * carrying one is left alone. The limit of that: a sister shop saved under a
 * bare place name, with this office as its address, does count as the chain —
 * nothing saved tells the two apart, and it's the chain in all but odd cases.
 */
const CHAIN_OFFICES: ReadonlyArray<{
	chain: string;
	address: RegExp;
	sisterBrands: readonly string[];
}> = [
	{
		chain: "CONTINENTE",
		address: / JOAO MENDONCA (?:N ?[ORº]? ?)?505 (?:.* )?4464 503 /,
		sisterBrands: [
			"WORTEN",
			"WELLS",
			"WELL S",
			"ZIPPY",
			"MO",
			"MODALFA",
			"NOTE",
			"BAGGA",
			"ZU",
			"HOME STORY",
			"HOMESTORY",
			"ARENAL",
			"DRUNI",
			"SPORT ZONE",
			"SPORTZONE",
			"SALSA",
			"MAXMAT",
			"MAX MAT",
			"BOM BOCADO",
			"BOOK IT",
			"WASHY",
		],
	},
	{
		chain: "PINGO DOCE",
		address: / AC?TOR ANTONIO SILVA (?:N ?[ORº]? ?)?7 (?:.* )?1649 033 /,
		sisterBrands: [
			"JERONYMO",
			"JERONIMO",
			"HUSSEL",
			"CODE",
			"BEM ESTAR",
			"BLISS",
		],
	},
];

/** The chain names the map can produce — for the "nudge toward an existing
 *  spelling" `<datalist>` on the review store-name input. Sorted for display. */
export const KNOWN_CHAIN_NAMES: readonly string[] = CHAIN_PATTERNS.map(
	([canonical]) => canonical,
).sort((a, b) => a.localeCompare(b));

const KNOWN_CHAIN_SET = new Set<string>(KNOWN_CHAIN_NAMES);

/** True when `needleTokens` appears as a contiguous run inside `tokens`. */
function containsRun(tokens: string[], needleTokens: string[]): boolean {
	if (needleTokens.length === 0 || needleTokens.length > tokens.length)
		return false;
	for (let i = 0; i <= tokens.length - needleTokens.length; i++) {
		if (needleTokens.every((t, j) => tokens[i + j] === t)) return true;
	}
	return false;
}

/** The chain whose registered office `address` is, unless the name says it's one of the group's other shops. */
function chainOfOffice(nameTokens: string[], address: string): string | null {
	const padded = ` ${normalize(address)} `;
	const office = CHAIN_OFFICES.find((o) => o.address.test(padded));
	if (!office) return null;
	const isSisterBrand = office.sisterBrands.some((brand) =>
		containsRun(nameTokens, brand.split(" ")),
	);
	return isSisterBrand ? null : office.chain;
}

/**
 * The chain a confirmed store belongs to, or — when neither its name nor its
 * address says — the name itself, trimmed. Never returns `""` for a non-empty
 * name. A chain in the name always beats the address: the name is what the user
 * reads and corrects.
 */
export function chainOf(storeName: string, address: string | null): string {
	const normalized = normalize(storeName);
	if (normalized === "") return storeName.trim();

	const tokens = normalized.split(" ");
	for (const [canonical, needles] of CHAIN_PATTERNS) {
		for (const needle of needles) {
			if (containsRun(tokens, needle.split(" "))) return canonical;
		}
	}
	const officeChain = address ? chainOfOffice(tokens, address) : null;
	return officeChain ?? storeName.trim();
}

/** What two spellings of one chain, or of one store outside the list, share. */
export function chainKeyOf(storeName: string, address: string | null): string {
	return normalizeStoreName(chainOf(storeName, address));
}

/**
 * Whether a `/receipts` store search finds this store: every word of the query
 * has to appear, whole or in part, in the store's chain or its own name. So
 * "continente", "bom sucesso" and "continente bom sucesso" all find
 * `CBD BOM SUCESSO`. Case, accents and punctuation don't count — the text is
 * read both with `WELL'S` as two words and as `WELLS` — and a query with no
 * letters or digits finds everything.
 */
export function matchesStoreSearch(
	store: { name: string; address: string | null },
	query: string,
): boolean {
	const names = `${chainOf(store.name, store.address)} ${store.name}`;
	const text = `${normalize(names)} ${normalize(names.replace(/['’´.]/g, ""))}`;
	return normalize(query)
		.split(" ")
		.every((word) => text.includes(word));
}

/** Whether a chain name came from the map (a real chain) rather than being a
 *  single independent store's own confirmed name. */
export function isKnownChain(name: string): boolean {
	return KNOWN_CHAIN_SET.has(name);
}

export interface StoreSpendInput {
	storeName: string;
	storeAddress: string | null;
	totalCents: number;
	receiptCount: number;
}

export interface ChainRow {
	/** A canonical chain name, a lone independent's own name, or the grouped
	 *  "Independent / other" label. */
	name: string;
	totalCents: number;
	receiptCount: number;
	/** Distinct store names folded into this row. */
	shopCount: number;
	/** The muted, grouped tail row — dimmed and italic in the list. */
	grouped: boolean;
}

export const INDEPENDENT_ROW_LABEL = "Independent / other";

/**
 * A store worth at least this share of the period's spend keeps its own row even
 * when the map does not recognise it; everything smaller is tail. Recognised
 * chains are never collapsed, however small — shopping at Aldi once is a fact
 * worth a row.
 */
export const DEFAULT_TAIL_SHARE_THRESHOLD = 0.05;

/**
 * Folds store rows onto chains and collapses the independent long tail.
 *
 * Every input cent lands in exactly one output row — recognised chains, named
 * independents above the threshold, and the grouped tail together sum back to
 * the input total, so "By store" reconciles with the period's total spend.
 */
export function buildChainBreakdown(
	inputs: StoreSpendInput[],
	options: { tailShareThreshold?: number } = {},
): { rows: ChainRow[]; totalCents: number } {
	const threshold = options.tailShareThreshold ?? DEFAULT_TAIL_SHARE_THRESHOLD;

	const folded = new Map<
		string,
		{ totalCents: number; receiptCount: number; shops: Set<string> }
	>();
	for (const input of inputs) {
		const key = chainOf(input.storeName, input.storeAddress);
		const entry = folded.get(key) ?? {
			totalCents: 0,
			receiptCount: 0,
			shops: new Set<string>(),
		};
		entry.totalCents += input.totalCents;
		entry.receiptCount += input.receiptCount;
		entry.shops.add(input.storeName);
		folded.set(key, entry);
	}

	const totalCents = [...folded.values()].reduce(
		(sum, e) => sum + e.totalCents,
		0,
	);

	const kept: ChainRow[] = [];
	const tail: {
		totalCents: number;
		receiptCount: number;
		shops: Set<string>;
	}[] = [];

	for (const [name, entry] of folded) {
		const share = totalCents > 0 ? entry.totalCents / totalCents : 0;
		if (isKnownChain(name) || share >= threshold) {
			kept.push({
				name,
				totalCents: entry.totalCents,
				receiptCount: entry.receiptCount,
				shopCount: entry.shops.size,
				grouped: false,
			});
		} else {
			tail.push(entry);
		}
	}

	kept.sort((a, b) => b.totalCents - a.totalCents);

	// One lone tail store stays itself — "keeps its own confirmed name rather
	// than being discarded" — and only slots back into rank order; two or more
	// become the grouped row, which always sits last.
	if (tail.length === 1) {
		const only = tail[0];
		kept.push({
			name: [...only.shops][0],
			totalCents: only.totalCents,
			receiptCount: only.receiptCount,
			shopCount: 1,
			grouped: false,
		});
		kept.sort((a, b) => b.totalCents - a.totalCents);
	} else if (tail.length >= 2) {
		kept.push({
			name: INDEPENDENT_ROW_LABEL,
			totalCents: tail.reduce((sum, e) => sum + e.totalCents, 0),
			receiptCount: tail.reduce((sum, e) => sum + e.receiptCount, 0),
			shopCount: tail.reduce((sum, e) => sum + e.shops.size, 0),
			grouped: true,
		});
	}

	return { rows: kept, totalCents };
}

/** One row of the "By store" table: a folded chain plus its rank and share. */
export interface StoreTableRow extends ChainRow {
	/** 1-based rank by spend among the non-grouped rows; `null` for the grouped
	 *  "Independent / other" row, which is a remainder rather than a rank. */
	rank: number | null;
	/** Share of the period's store spend, 0–100. */
	sharePercent: number;
}

/**
 * `ChainRow → StoreTableRow` — the rank and share, shared by the real
 * dashboard loader and the `/dev/flow-c` gallery so the two cannot drift.
 *
 * Row order is `buildChainBreakdown`'s (spend, tail last) and is kept as-is.
 */
export function buildStoreTableRows(breakdown: {
	rows: ChainRow[];
	totalCents: number;
}): StoreTableRow[] {
	let rank = 0;
	return breakdown.rows.map((row) => ({
		...row,
		rank: row.grouped ? null : ++rank,
		sharePercent:
			breakdown.totalCents > 0
				? (row.totalCents / breakdown.totalCents) * 100
				: 0,
	}));
}
