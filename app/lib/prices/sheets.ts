/**
 * The sheets over Prices and the price search, by what is in their address:
 * `#see-thing/tomatoes.plum`. Names of stores can hold anything, so every part
 * is escaped.
 */
export type PriceSheet =
	/** One product, and the line of one store's prices when it asks for that. */
	| { kind: "thing"; key: string; store?: string }
	/** Its receipts, of one pack size or all. */
	| { kind: "bought"; key: string; pack?: string }
	| { kind: "group"; group: string }
	| { kind: "store"; store: string }
	| { kind: "even" }
	| { kind: "rules" };

export function sheetId(sheet: PriceSheet): string {
	const { kind, ...rest } = sheet;
	const parts = Object.values(rest).filter((part) => part !== undefined);
	return [kind, ...parts.map(encodeURIComponent)].join("/");
}

function decoded(part: string): string {
	try {
		return decodeURIComponent(part);
	} catch {
		return "";
	}
}

/** Null for any other page's sheet. */
export function readSheet(id: string | null): PriceSheet | null {
	const [kind, first, second] = (id ?? "").split("/").map(decoded);
	if (kind === "even" || kind === "rules") return { kind };
	if (!first) return null;
	if (kind === "thing") return { kind, key: first, store: second };
	if (kind === "bought") return { kind, key: first, pack: second };
	if (kind === "group") return { kind, group: first };
	if (kind === "store") return { kind, store: first };
	return null;
}
