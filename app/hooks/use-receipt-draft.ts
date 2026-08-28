import { type DragEvent, useCallback, useState } from "react";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import {
	addItem,
	commitItemPrice,
	commitTotalPaid,
	createReceiptDraft,
	type EditableItemField,
	moveItem,
	type PriceField,
	type ReceiptDraft,
	removeItem,
	updateItemField,
	updateItemPriceInput,
	updatePantryRelevant,
	updateStore,
	updateTotalPaidInput,
	updateTransactionDate,
} from "~/lib/receipt-draft";

export type ItemDragHandlers = {
	onDragStart: (index: number) => void;
	onDragOver: (event: DragEvent<HTMLElement>, index: number) => void;
	onDragLeave: (event: DragEvent<HTMLElement>) => void;
	onDrop: (event: DragEvent<HTMLElement>, index: number) => void;
	onDragEnd: () => void;
};

export type ReceiptDraftActions = {
	setStoreField: (field: "name" | "address", value: string) => void;
	setTransactionDate: (isoDate: string) => void;
	setTotalPaidInput: (value: string) => void;
	commitTotalPaidInput: () => void;
	setPantryRelevant: (pantryRelevant: boolean) => void;
	setItemField: <Field extends EditableItemField>(
		id: number,
		field: Field,
		value: ExtractedReceiptItem[Field],
	) => void;
	setItemPriceInput: (id: number, field: PriceField, value: string) => void;
	commitItemPriceInput: (id: number, field: PriceField) => void;
	addItem: () => void;
	removeItem: (id: number) => void;
};

export type UseReceiptDraft = {
	draft: ReceiptDraft;
	actions: ReceiptDraftActions;
	/** Index of the row being dragged, or `null` when no drag is in progress. */
	draggedIndex: number | null;
	/** Index of the row the dragged item would be dropped onto. */
	dragOverIndex: number | null;
	dragHandlers: ItemDragHandlers;
};

/**
 * Owns the review page's editable state: the receipt itself, the raw text of
 * its money inputs, and the in-flight drag. Every transition lives in
 * `~/lib/receipt-draft` as a pure function, so this hook is only wiring.
 */
export function useReceiptDraft(extracted: ExtractedReceipt): UseReceiptDraft {
	const [draft, setDraft] = useState<ReceiptDraft>(() =>
		createReceiptDraft(extracted),
	);
	const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
	const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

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

	const setPantryRelevant = useCallback(
		(pantryRelevant: boolean) =>
			setDraft((prev) => updatePantryRelevant(prev, pantryRelevant)),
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

	const appendItem = useCallback(() => setDraft(addItem), []);

	const dropItem = useCallback(
		(id: number) => setDraft((prev) => removeItem(prev, id)),
		[],
	);

	const onDragStart = useCallback((index: number) => {
		setDraggedIndex(index);
	}, []);

	const onDragOver = useCallback(
		(event: DragEvent<HTMLElement>, index: number) => {
			event.preventDefault();
			event.dataTransfer.dropEffect = "move";
			if (draggedIndex !== null && draggedIndex !== index) {
				setDragOverIndex(index);
			}
		},
		[draggedIndex],
	);

	const onDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
		// `dragleave` bubbles, so it also fires when the cursor crosses a boundary
		// between two children of the same card. Only clear the indicator when the
		// pointer has actually left the card.
		if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
			return;
		}
		setDragOverIndex(null);
	}, []);

	const onDrop = useCallback(
		(event: DragEvent<HTMLElement>, dropIndex: number) => {
			event.preventDefault();
			if (draggedIndex !== null && draggedIndex !== dropIndex) {
				setDraft((prev) => moveItem(prev, draggedIndex, dropIndex));
			}
			setDraggedIndex(null);
			setDragOverIndex(null);
		},
		[draggedIndex],
	);

	const onDragEnd = useCallback(() => {
		setDraggedIndex(null);
		setDragOverIndex(null);
	}, []);

	return {
		draft,
		actions: {
			setStoreField,
			setTransactionDate,
			setTotalPaidInput,
			commitTotalPaidInput,
			setPantryRelevant,
			setItemField,
			setItemPriceInput,
			commitItemPriceInput,
			addItem: appendItem,
			removeItem: dropItem,
		},
		draggedIndex,
		dragOverIndex,
		dragHandlers: {
			onDragStart,
			onDragOver,
			onDragLeave,
			onDrop,
			onDragEnd,
		},
	};
}
