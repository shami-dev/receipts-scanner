/**
 * "By store" — folding a period's store rows onto the retail chain behind each
 * one, and the trip economics that fall out of it.
 *
 * The store name is a field the user confirms at review (`review-details-panel`),
 * so five Lidl branches are already five `stores` rows carrying one name and
 * grouping by `stores.name` is most of the way to a chain grouping. What is left
 * is legacy noise — `PINGO DOCE - LOJA 0421`, `Continente Bom Dia Benfica` — and
 * that is what `chainOf` normalises away, at read time, with no migration.
 *
 * An unmatched name keeps *itself* rather than being thrown away: a name the map
 * does not know is still a real place the household shopped. Only the long tail
 * of small independents collapses into one muted "Independent / other" row, so
 * the list stays short without pretending a corner shop is a chain.
 */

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
	["Continente", ["CONTINENTE", "MODELO"]],
	["Pingo Doce", ["PINGO DOCE"]],
	["Lidl", ["LIDL"]],
	["Auchan", ["AUCHAN", "JUMBO"]],
	// "ECOMARCHE" (Écomarché) is a distinct Intermarché fascia, not subsumed by
	// the "INTERMARCHE" needle — one token each, matched as whole tokens.
	["Intermarché", ["INTERMARCHE", "ECOMARCHE"]],
	["Minipreço", ["MINIPRECO"]],
	["Mercadona", ["MERCADONA"]],
	["Froiz", ["FROIZ"]],
	["Aldi", ["ALDI"]],
	["El Corte Inglés", ["CORTE INGLES"]],
	["Recheio", ["RECHEIO"]],
	["Makro", ["MAKRO"]],
	["Spar", ["SPAR", "EUROSPAR"]],
	["Amanhecer", ["AMANHECER"]],
	["Meu Super", ["MEU SUPER"]],
	["Coviran", ["COVIRAN"]],
	["Celeiro", ["CELEIRO"]],
	["Go Natural", ["GO NATURAL"]],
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

/**
 * The chain a confirmed store name belongs to, or — when the map does not know
 * it — the name itself, trimmed. Never returns `""` for a non-empty input.
 */
export function chainOf(storeName: string): string {
	const normalized = normalize(storeName);
	if (normalized === "") return storeName.trim();

	const tokens = normalized.split(" ");
	for (const [canonical, needles] of CHAIN_PATTERNS) {
		for (const needle of needles) {
			if (containsRun(tokens, needle.split(" "))) return canonical;
		}
	}
	return storeName.trim();
}

/** Whether a chain name came from the map (a real chain) rather than being a
 *  single independent store's own confirmed name. */
export function isKnownChain(name: string): boolean {
	return KNOWN_CHAIN_SET.has(name);
}

export interface StoreSpendInput {
	storeName: string;
	totalCents: number;
	receiptCount: number;
	/** Scanned lines across those receipts — 0 for a store whose receipts have
	 *  no itemised lines on record. */
	itemCount: number;
}

export interface ChainRow {
	/** A canonical chain name, a lone independent's own name, or the grouped
	 *  "Independent / other" label. */
	name: string;
	totalCents: number;
	receiptCount: number;
	itemCount: number;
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
		{
			totalCents: number;
			receiptCount: number;
			itemCount: number;
			shops: Set<string>;
		}
	>();
	for (const input of inputs) {
		const key = chainOf(input.storeName);
		const entry = folded.get(key) ?? {
			totalCents: 0,
			receiptCount: 0,
			itemCount: 0,
			shops: new Set<string>(),
		};
		entry.totalCents += input.totalCents;
		entry.receiptCount += input.receiptCount;
		entry.itemCount += input.itemCount;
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
		itemCount: number;
		shops: Set<string>;
	}[] = [];

	for (const [name, entry] of folded) {
		const share = totalCents > 0 ? entry.totalCents / totalCents : 0;
		if (isKnownChain(name) || share >= threshold) {
			kept.push({
				name,
				totalCents: entry.totalCents,
				receiptCount: entry.receiptCount,
				itemCount: entry.itemCount,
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
			itemCount: only.itemCount,
			shopCount: 1,
			grouped: false,
		});
		kept.sort((a, b) => b.totalCents - a.totalCents);
	} else if (tail.length >= 2) {
		kept.push({
			name: INDEPENDENT_ROW_LABEL,
			totalCents: tail.reduce((sum, e) => sum + e.totalCents, 0),
			receiptCount: tail.reduce((sum, e) => sum + e.receiptCount, 0),
			itemCount: tail.reduce((sum, e) => sum + e.itemCount, 0),
			shopCount: tail.reduce((sum, e) => sum + e.shops.size, 0),
			grouped: true,
		});
	}

	return { rows: kept, totalCents };
}

/**
 * The header count, e.g. "4 chains + independents". Independents — whether the
 * grouped row or a lone named store below the chain map — are named together
 * rather than counted, since the point of the row is that they are a remainder.
 */
export function describeChainCount(rows: ChainRow[]): string {
	const chainCount = rows.filter(
		(r) => !r.grouped && isKnownChain(r.name),
	).length;
	const hasIndependents = rows.some((r) => r.grouped || !isKnownChain(r.name));

	if (chainCount === 0) return "independent shops only";
	const chains = `${chainCount} ${chainCount === 1 ? "chain" : "chains"}`;
	return hasIndependents ? `${chains} + independents` : chains;
}

/** One row of the "By store" table: a folded chain plus the trip arithmetic
 *  the table is for. */
export interface StoreTableRow extends ChainRow {
	/** `totalCents / receiptCount`, rounded to the cent — the figure a bank
	 *  statement cannot produce. */
	perTripCents: number;
	/** Scanned lines per trip, or `null` when this row has no lines on record
	 *  (pre-itemisation receipts) and an average would be a made-up 0. */
	itemsPerTrip: number | null;
	/** Share of the period's store spend, 0–100. */
	sharePercent: number;
}

/**
 * `ChainRow → StoreTableRow` — the per-trip averages, shared by the real
 * dashboard loader and the `/dev/flow-c` gallery so the two cannot drift.
 *
 * Row order is `buildChainBreakdown`'s (spend, tail last) and is kept as-is:
 * the table is first a ranking by spend, with `Per trip` read across a row
 * rather than down the column. Sorting by the average would bury the chain most
 * of the money went to under a single expensive trip somewhere else.
 */
export function buildStoreTableRows(breakdown: {
	rows: ChainRow[];
	totalCents: number;
}): StoreTableRow[] {
	return breakdown.rows.map((row) => ({
		...row,
		perTripCents:
			row.receiptCount > 0 ? Math.round(row.totalCents / row.receiptCount) : 0,
		itemsPerTrip:
			row.receiptCount > 0 && row.itemCount > 0
				? row.itemCount / row.receiptCount
				: null,
		sharePercent:
			breakdown.totalCents > 0
				? (row.totalCents / breakdown.totalCents) * 100
				: 0,
	}));
}
