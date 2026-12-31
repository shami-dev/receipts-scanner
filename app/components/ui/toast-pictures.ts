import accountClosed from "~/assets/pictures/account-closed.svg";
import photoUnsent from "~/assets/pictures/photo-unsent.svg";
import receiptBinned from "~/assets/pictures/receipt-binned.svg";
import receiptEdited from "~/assets/pictures/receipt-edited.svg";
import receiptEmailed from "~/assets/pictures/receipt-emailed.svg";
import receiptLater from "~/assets/pictures/receipt-later.svg";
import receiptMissing from "~/assets/pictures/receipt-missing.svg";
import receiptSaved from "~/assets/pictures/receipt-saved.svg";
import receiptScanned from "~/assets/pictures/receipt-scanned.svg";
import receiptTorn from "~/assets/pictures/receipt-torn.svg";
import receiptUnsure from "~/assets/pictures/receipt-unsure.svg";

/** The small drawings on toasts, by what they say. */
export const TOAST_PICTURES = {
	saved: receiptSaved,
	edited: receiptEdited,
	binned: receiptBinned,
	later: receiptLater,
	scanned: receiptScanned,
	emailed: receiptEmailed,
	missing: receiptMissing,
	unsure: receiptUnsure,
	unsent: photoUnsent,
	torn: receiptTorn,
	accountClosed,
} as const;

export type ToastPicture = keyof typeof TOAST_PICTURES;

export function isToastPicture(value: unknown): value is ToastPicture {
	return typeof value === "string" && Object.hasOwn(TOAST_PICTURES, value);
}
