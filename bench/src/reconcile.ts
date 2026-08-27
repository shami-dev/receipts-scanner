/**
 * The bridge from a CanonicalReceipt into the shape `reconcileReceipt()`
 * expects is app code now (`app/lib/extraction-schema.ts`), alongside the
 * schema it reads — the app runs the same oracles over the same contract. Both
 * it and `reconcileReceipt` itself are imported by relative path rather than
 * duplicated here.
 */

import {
	type CanonicalReceipt,
	toReconciliationReceipt,
} from "../../app/lib/extraction-schema";
import { reconcileReceipt } from "../../app/lib/reconciliation";

export { toReconciliationReceipt };

export function reconcileCanonicalReceipt(receipt: CanonicalReceipt) {
	return reconcileReceipt(toReconciliationReceipt(receipt));
}
