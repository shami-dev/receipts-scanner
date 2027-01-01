/**
 * What the list knows about one receipt: the ones before and after it, whether
 * it is a copy of another, which of its items were asked for, and when else each
 * of them was bought. No markup in here.
 */

import { formatCurrency } from "~/lib/format";
import { dayMonth, monthKeyOf, yearOf } from "~/lib/insights/period";
import { repeatsIn } from "~/lib/insights/scope";
import {
	type Code,
	findReceipts,
	isNarrowed,
	type ListedReceipt,
	type ListRequest,
	stripesOf,
} from "~/lib/receipts-list";

/** A receipt to go to. */
export interface Neighbour {
	id: string;
	store: string;
	/** "22 Dec" */
	day: string;
}

/** Another receipt with the same product. */
export interface OtherTime extends Neighbour {
	price: string;
}

/** The other receipts with an item's product, the latest first. */
export interface OtherTimes {
	productTypeId: string;
	/** The latest few. */
	latest: OtherTime[];
	/** All receipts with it, this one included. */
	count: number;
}

export interface ReceiptContext {
	/** The month of the list it is on. */
	month: string;
	/** As the list has them: of one product, the next ones with it. */
	older: Neighbour | null;
	newer: Neighbour | null;
	/** The receipt this one is a copy of. Only that one is counted. */
	copyOf: string | null;
	/** Its food groups, as a barcode. */
	stripes: Code["stripes"];
	/** The places of the product that was asked for. */
	found: number[];
	/** In the order of the items. */
	times: OtherTimes[];
}

const MAX_TIMES = 4;

/** `receipts` oldest first. Null when the receipt isn't one of them. */
export function receiptContext(
	receipts: readonly ListedReceipt[],
	id: string,
	request: Pick<ListRequest, "product" | "store">,
): ReceiptContext | null {
	const receipt = receipts.find((other) => other.id === id);
	if (!receipt) return null;

	const hits = isNarrowed(request) ? findReceipts(receipts, request) : [];
	const hit = hits.find((found) => found.receipt.id === id);
	// Opened by its address, with a product it hasn't: the whole list, then.
	const list = hit ? hits.map((found) => found.receipt) : receipts;
	const at = list.indexOf(receipt);

	const neighbour = (other: ListedReceipt | undefined): Neighbour | null =>
		other
			? { id: other.id, store: other.store, day: dayText(other, receipt) }
			: null;
	return {
		month: monthKeyOf(receipt.day),
		older: neighbour(list[at - 1]),
		newer: neighbour(list[at + 1]),
		copyOf: repeatsIn(receipts).get(id) ?? null,
		stripes: stripesOf(receipt.items, 1),
		found: hit?.items ?? [],
		times: receipt.items.map(({ productTypeId }) =>
			otherTimes(receipts, receipt, productTypeId),
		),
	};
}

/** With its year where that is another one than this receipt's. */
const dayText = ({ day }: ListedReceipt, beside: ListedReceipt): string =>
	yearOf(day) === yearOf(beside.day)
		? dayMonth(day)
		: `${dayMonth(day)} ${yearOf(day)}`;

function otherTimes(
	receipts: readonly ListedReceipt[],
	receipt: ListedReceipt,
	productTypeId: string,
): OtherTimes {
	const all = receipts.flatMap((other) => {
		const item = other.items.find(
			(bought) => bought.productTypeId === productTypeId,
		);
		return item ? [{ other, cents: item.cents }] : [];
	});
	return {
		productTypeId,
		latest: all
			.filter(({ other }) => other !== receipt)
			.slice(-MAX_TIMES)
			.reverse()
			.map(({ other, cents }) => ({
				id: other.id,
				store: other.store,
				day: dayText(other, receipt),
				price: formatCurrency(cents),
			})),
		count: all.length,
	};
}
