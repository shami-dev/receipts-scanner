import { dayOf, isoDate, monthKeyOf } from "~/lib/insights/period";
import { repeatsIn } from "~/lib/insights/scope";
import { countPendingReceipts } from "~/lib/pending-receipt.server";
import {
	CATEGORY_DISPLAY_NAMES,
	subcategoryById,
} from "~/lib/receipt-taxonomy";
import { getInsightReceiptsForUser } from "~/lib/receipts.server";
import type { ExportData } from "./types";

/**
 * Everything one person can export: their own saved receipts. A receipt saved
 * twice is in it once, so a file adds up to what the dashboard says.
 */
export async function getExportForUser(
	userId: string,
	now: Date = new Date(),
): Promise<ExportData> {
	const [all, waiting] = await Promise.all([
		getInsightReceiptsForUser(userId),
		countPendingReceipts(userId),
	]);
	const copies = repeatsIn(all);
	return {
		thisMonth: monthKeyOf(dayOf(now)),
		waiting,
		copies: all
			.filter(({ id }) => copies.has(id))
			.map(({ day }) => monthKeyOf(day)),
		receipts: all
			.filter(({ id }) => !copies.has(id))
			.map((receipt) => ({
				date: isoDate(receipt.day),
				store: receipt.store,
				address: receipt.storeAddress,
				currency: receipt.currency,
				paidCents: receipt.paidCents,
				depositCents: receipt.depositCents,
				items: receipt.items.map((item) => {
					const place = subcategoryById(item.subcategoryId);
					return {
						name: item.name,
						printed: item.printed,
						category: place ? CATEGORY_DISPLAY_NAMES[place.category] : "",
						subcategory: place?.name ?? "",
						packs: item.packs,
						amount: item.amount,
						paidCents: item.cents,
						fullCents: item.price.fullCents,
					};
				}),
			})),
	};
}
