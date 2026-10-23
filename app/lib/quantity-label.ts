import { isMeasuredUnit, type ReconciliationUnit } from "~/lib/reconciliation";

/**
 * The small print under a line's price on the read-only receipt page: "×2"
 * for a counted line, "1.24 kg" or "1.5 l" for a measured one. Nothing for
 * one piece, or for a measured line whose receipt printed no amount — showing
 * "1 kg" there would be a weight nobody read.
 */
export function quantityLabel(item: {
	quantity: number | null;
	unit: ReconciliationUnit;
}): string | undefined {
	if (isMeasuredUnit(item.unit)) {
		return item.quantity === null ? undefined : `${item.quantity} ${item.unit}`;
	}
	const quantity = item.quantity ?? 1;
	return quantity === 1 ? undefined : `×${quantity}`;
}
