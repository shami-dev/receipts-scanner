/**
 * Bridges a CanonicalReceipt into the shape reconcileReceipt() expects.
 * reconcileReceipt itself is shared app code (app/lib/reconciliation.ts) —
 * bench imports it by relative path rather than duplicating the oracles.
 */

import {
	type ReconciliationReceipt,
	reconcileReceipt,
} from "../../app/lib/reconciliation";
import type { CanonicalReceipt } from "./schema";

export function toReconciliationReceipt(
	receipt: CanonicalReceipt,
): ReconciliationReceipt {
	return {
		totalPaidCents: receipt.totalPaidCents,
		basketDiscountCents: receipt.basketDiscountCents,
		totalSavingsCents: receipt.totalSavingsCents,
		reportedSavingsCents: receipt.reportedSavingsCents,
		items: receipt.items.map((item) => ({
			rawName: item.rawName,
			unit: item.unit,
			grossPriceCents: item.grossPriceCents,
			discountCents: item.discountCents,
			totalPriceCents: item.totalPriceCents,
			taxClass: item.taxClass,
			ean: item.ean,
		})),
	};
}

export function reconcileCanonicalReceipt(receipt: CanonicalReceipt) {
	return reconcileReceipt(toReconciliationReceipt(receipt));
}
