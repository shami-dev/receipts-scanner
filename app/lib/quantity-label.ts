import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { linePackSize, pricePerMeasureText } from "~/lib/pack-size";
import { isMeasuredUnit } from "~/lib/reconciliation";

/**
 * The small print under a line's price on the read-only receipt page, a line
 * each: how much was bought, then what that comes to per kg or per litre.
 *
 * - "×2" for a counted line, "300 ml" for one pack whose size is known, and
 *   "2 × 300 ml" for two. A multipack keeps its own line under the count:
 *   "2 × 6 × 1.5 l" would take working out.
 * - "1.24 kg" or "1.5 l" for a measured one.
 *
 * Nothing for one piece of no known size, or for a measured line whose receipt
 * printed no amount — showing "1 kg" there would be a weight nobody read.
 */
export function purchaseDetails(
	item: ExtractedReceiptItem,
	currency: string,
): string[] {
	if (isMeasuredUnit(item.unit)) {
		return item.quantity === null ? [] : [`${item.quantity} ${item.unit}`];
	}
	const quantity = item.quantity ?? 1;
	const size = linePackSize(item);
	const count = quantity === 1 ? [] : [`×${quantity}`];
	if (size === null) return count;
	const amount =
		quantity !== 1 && size.count === 1
			? [`${quantity} × ${size.label}`]
			: [...count, size.label];
	const perMeasure = pricePerMeasureText(item, currency);
	return perMeasure ? [...amount, perMeasure] : amount;
}
