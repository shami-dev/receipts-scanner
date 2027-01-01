import { useCallback, useMemo, useState } from "react";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import {
	addItem,
	commitBasketDiscount,
	commitDeposit,
	commitItemPackSize,
	commitItemPrice,
	commitItemQuantity,
	commitTotalPaid,
	createReceiptDraft,
	type EditableItemField,
	type ItemPlace,
	type PriceField,
	type ReceiptDraft,
	removeItem,
	removeItemDiscount,
	resumeReceiptDraft,
	setChangeElsewhere,
	setItemPlace,
	setItemProduct,
	updateBasketDiscountInput,
	updateDepositInput,
	updateItemField,
	updateItemPackSizeInput,
	updateItemPriceInput,
	updateItemQuantityInput,
	updateStore,
	updateTotalPaidInput,
	updateTransactionDate,
	withoutBlankItems,
} from "~/lib/receipt-draft";

export type ReceiptDraftActions = {
	/** Swaps in a whole draft: edits kept across a reload. */
	replaceDraft: (draft: ReceiptDraft) => void;
	setStoreField: (field: "name" | "address", value: string) => void;
	setTransactionDate: (isoDate: string) => void;
	setTotalPaidInput: (value: string) => void;
	commitTotalPaidInput: () => void;
	setDepositInput: (value: string) => void;
	commitDepositInput: () => void;
	setBasketDiscountInput: (value: string) => void;
	commitBasketDiscountInput: () => void;
	setItemField: <Field extends EditableItemField>(
		id: number,
		field: Field,
		value: ExtractedReceiptItem[Field],
	) => void;
	setItemProduct: (id: number, product: ItemPlace & { name: string }) => void;
	setItemPlace: (id: number, place: ItemPlace) => void;
	setItemQuantityInput: (id: number, value: string) => void;
	commitItemQuantityInput: (id: number) => void;
	setItemPackSizeInput: (id: number, value: string) => void;
	commitItemPackSizeInput: (id: number) => void;
	setItemPriceInput: (id: number, field: PriceField, value: string) => void;
	commitItemPriceInput: (id: number, field: PriceField) => void;
	setItemChangeElsewhere: (id: number, changeElsewhere: boolean) => void;
	addItem: () => void;
	removeItem: (id: number) => void;
	removeItemDiscount: (id: number) => void;
};

export type UseReceiptDraft = {
	draft: ReceiptDraft;
	/** The draft without a new item that is still blank: what to save and keep. */
	filled: ReceiptDraft;
	actions: ReceiptDraftActions;
};

/**
 * Owns the review page's editable state: the receipt itself, and the raw text
 * of its quantity and money inputs. Every transition lives in
 * `~/lib/receipt-draft` as a pure function, so this hook is only wiring.
 *
 * `resumeFrom` is a review parked with "Review later": when given, the form
 * starts from it instead of from `extracted`.
 */
export function useReceiptDraft(
	extracted: ExtractedReceipt,
	resumeFrom?: ReceiptDraft | null,
): UseReceiptDraft {
	const [draft, setDraft] = useState<ReceiptDraft>(() =>
		resumeFrom ? resumeReceiptDraft(resumeFrom) : createReceiptDraft(extracted),
	);

	const setStoreField = useCallback(
		(field: "name" | "address", value: string) =>
			setDraft((prev) => updateStore(prev, field, value)),
		[],
	);

	const setTransactionDate = useCallback(
		(isoDate: string) =>
			setDraft((prev) => updateTransactionDate(prev, isoDate)),
		[],
	);

	const setTotalPaidInput = useCallback(
		(value: string) => setDraft((prev) => updateTotalPaidInput(prev, value)),
		[],
	);

	const commitTotalPaidInput = useCallback(() => setDraft(commitTotalPaid), []);

	const setDepositInput = useCallback(
		(value: string) => setDraft((prev) => updateDepositInput(prev, value)),
		[],
	);

	const commitDepositInput = useCallback(() => setDraft(commitDeposit), []);

	const setBasketDiscountInput = useCallback(
		(value: string) =>
			setDraft((prev) => updateBasketDiscountInput(prev, value)),
		[],
	);

	const commitBasketDiscountInput = useCallback(
		() => setDraft(commitBasketDiscount),
		[],
	);

	const setItemField = useCallback(
		<Field extends EditableItemField>(
			id: number,
			field: Field,
			value: ExtractedReceiptItem[Field],
		) => setDraft((prev) => updateItemField(prev, id, field, value)),
		[],
	);

	const pickItemProduct = useCallback(
		(id: number, product: ItemPlace & { name: string }) =>
			setDraft((prev) => setItemProduct(prev, id, product)),
		[],
	);

	const moveItemProduct = useCallback(
		(id: number, place: ItemPlace) =>
			setDraft((prev) => setItemPlace(prev, id, place)),
		[],
	);

	const setItemQuantityInput = useCallback(
		(id: number, value: string) =>
			setDraft((prev) => updateItemQuantityInput(prev, id, value)),
		[],
	);

	const commitItemQuantityInput = useCallback(
		(id: number) => setDraft((prev) => commitItemQuantity(prev, id)),
		[],
	);

	const setItemPackSizeInput = useCallback(
		(id: number, value: string) =>
			setDraft((prev) => updateItemPackSizeInput(prev, id, value)),
		[],
	);

	const commitItemPackSizeInput = useCallback(
		(id: number) => setDraft((prev) => commitItemPackSize(prev, id)),
		[],
	);

	const setItemPriceInput = useCallback(
		(id: number, field: PriceField, value: string) =>
			setDraft((prev) => updateItemPriceInput(prev, id, field, value)),
		[],
	);

	const commitItemPriceInput = useCallback(
		(id: number, field: PriceField) =>
			setDraft((prev) => commitItemPrice(prev, id, field)),
		[],
	);

	const setItemChangeElsewhere = useCallback(
		(id: number, changeElsewhere: boolean) =>
			setDraft((prev) => setChangeElsewhere(prev, id, changeElsewhere)),
		[],
	);

	const appendItem = useCallback(() => setDraft(addItem), []);

	const dropItem = useCallback(
		(id: number) => setDraft((prev) => removeItem(prev, id)),
		[],
	);

	const dropItemDiscount = useCallback(
		(id: number) => setDraft((prev) => removeItemDiscount(prev, id)),
		[],
	);

	const filled = useMemo(() => withoutBlankItems(draft), [draft]);

	return {
		draft,
		filled,
		actions: {
			replaceDraft: setDraft,
			setStoreField,
			setTransactionDate,
			setTotalPaidInput,
			commitTotalPaidInput,
			setDepositInput,
			commitDepositInput,
			setBasketDiscountInput,
			commitBasketDiscountInput,
			setItemField,
			setItemProduct: pickItemProduct,
			setItemPlace: moveItemProduct,
			setItemQuantityInput,
			commitItemQuantityInput,
			setItemPackSizeInput,
			commitItemPackSizeInput,
			setItemPriceInput,
			commitItemPriceInput,
			setItemChangeElsewhere,
			addItem: appendItem,
			removeItem: dropItem,
			removeItemDiscount: dropItemDiscount,
		},
	};
}
