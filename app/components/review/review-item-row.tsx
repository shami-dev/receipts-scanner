import { useState } from "react";
import type { ItemDragHandlers } from "~/hooks/use-receipt-draft";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import type {
	EditableItemField,
	PriceField,
	ReceiptItemDraft,
} from "~/lib/receipt-draft";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	canonicalizeSubcategory,
	isValidCategoryId,
	subcategoryOptions,
} from "~/lib/receipt-taxonomy";
import { UNITS } from "~/lib/reconciliation";

interface ReviewItemRowProps {
	entry: ReceiptItemDraft;
	/** Position in the list — drives the drag order and the Remove aria-label. */
	index: number;
	isDragging: boolean;
	isDropTarget: boolean;
	/** Index of the row being dragged, so the drop line can sit on the edge the
	 * item would actually land against. `null` when no drag is in progress. */
	draggedIndex: number | null;
	/** The receipt must keep at least one item. */
	canRemove: boolean;
	/** Subcategory names already stored, keyed by category id. */
	knownSubcategories: Record<string, string[]>;
	onFieldChange: <Field extends EditableItemField>(
		id: number,
		field: Field,
		value: ExtractedReceiptItem[Field],
	) => void;
	onPriceChange: (id: number, field: PriceField, value: string) => void;
	onPriceBlur: (id: number, field: PriceField) => void;
	onRemove: (id: number) => void;
	drag: ItemDragHandlers;
}

/**
 * One item, as a row in a `divide-y` list rather than a card — the density that
 * makes a 40-line receipt scannable. Carries every field the old card did,
 * including `productType` and the per-item groceries flag; the category select
 * renders `CATEGORY_DISPLAY_NAMES` rather than the raw ids the old card showed.
 *
 * The parent renders `<ul className="divide-y">`.
 */
export function ReviewItemRow({
	entry,
	index,
	isDragging,
	isDropTarget,
	draggedIndex,
	canRemove,
	knownSubcategories,
	onFieldChange,
	onPriceChange,
	onPriceBlur,
	onRemove,
	drag,
}: ReviewItemRowProps) {
	const { id, item } = entry;
	// Only an explicit `false` flags a line: a draft written before relevance
	// existed carries nothing here, and "nobody judged" is not "not groceries".
	const isFlagged = item.pantryRelevant === false;
	// Chrome/Safari kill text selection inside any draggable ancestor, so the
	// row is only `draggable` while the handle itself is held (see #19).
	const [isHandleHeld, setIsHandleHeld] = useState(false);

	// The select is driven by the *canonicalised* name — see the long note in the
	// old `receipt-item-card.tsx`; the reasoning is unchanged.
	const resolved = canonicalizeSubcategory(item.category, item.subcategory);
	const subcategoryValue = resolved?.name ?? "";
	const isProposed = resolved?.canonical === false;

	const options = subcategoryOptions(
		item.category,
		knownSubcategories[item.category] ?? [],
		subcategoryValue,
	);

	// The drop line sits on the trailing edge when dragging downward, the leading
	// edge otherwise — so it always shows where the item comes to rest.
	const dropEdge =
		isDropTarget && draggedIndex !== null && draggedIndex < index
			? "border-b-2 border-b-primary"
			: isDropTarget
				? "border-t-2 border-t-primary"
				: "";

	return (
		<li
			draggable={isHandleHeld}
			onDragStart={(e) => {
				drag.onDragStart(index);
				e.dataTransfer.effectAllowed = "move";
			}}
			onDragOver={(e) => drag.onDragOver(e, index)}
			onDragLeave={(e) => drag.onDragLeave(e)}
			onDrop={(e) => drag.onDrop(e, index)}
			onDragEnd={() => {
				setIsHandleHeld(false);
				drag.onDragEnd();
			}}
			className={`px-5 py-4 ${
				isFlagged || isProposed ? "bg-warning/5" : ""
			} ${isDragging ? "opacity-50" : ""} ${dropEdge}`}
		>
			<div className="flex items-start gap-3">
				{/* Mouse-only reorder affordance — hidden from keyboard and AT since
				    there is no keyboard reordering. */}
				<button
					type="button"
					tabIndex={-1}
					aria-hidden
					className="drag-handle shrink-0 cursor-grab pt-7 font-mono text-base text-base-content/30 hover:text-base-content/70"
					onMouseDown={() => setIsHandleHeld(true)}
					onMouseUp={() => setIsHandleHeld(false)}
				>
					<span aria-hidden>⠿</span>
				</button>

				<div className="flex min-w-0 grow flex-col gap-3">
					<div className="grid grid-cols-12 gap-3">
						<label className="col-span-12 flex flex-col gap-1.5 sm:col-span-6">
							<span className="text-2xs font-medium text-base-content/70">
								Item
							</span>
							<input
								id={`item-${index}-rawName`}
								type="text"
								className="input input-bordered input-sm w-full"
								value={item.rawName}
								onChange={(e) => onFieldChange(id, "rawName", e.target.value)}
							/>
						</label>

						<label className="col-span-12 flex flex-col gap-1.5 sm:col-span-3">
							<span className="text-2xs font-medium text-base-content/70">
								Product type
							</span>
							<input
								id={`item-${index}-productType`}
								type="text"
								className="input input-bordered input-sm w-full"
								value={item.productType}
								onChange={(e) =>
									onFieldChange(id, "productType", e.target.value)
								}
							/>
						</label>

						<label className="col-span-6 flex flex-col gap-1.5 sm:col-span-1">
							<span className="text-2xs font-medium text-base-content/70">
								Qty
							</span>
							<input
								id={`item-${index}-quantity`}
								type="number"
								min={0}
								step={0.001}
								className="input input-bordered input-sm w-full font-mono"
								// A receipt that printed no quantity means one of the thing.
								value={item.quantity ?? 1}
								onChange={(e) =>
									onFieldChange(
										id,
										"quantity",
										Number.parseFloat(e.target.value) || 0,
									)
								}
							/>
						</label>

						<label className="col-span-6 flex flex-col gap-1.5 sm:col-span-2">
							<span className="text-2xs font-medium text-base-content/70">
								Unit
							</span>
							<select
								id={`item-${index}-unit`}
								className="select select-bordered select-sm w-full"
								value={item.unit}
								onChange={(e) => {
									// Narrow rather than cast — mirrors the category select
									// below. Every option comes from `UNITS`, so this only
									// keeps the write honest without an `as`.
									const next = UNITS.find((u) => u === e.target.value);
									if (next) onFieldChange(id, "unit", next);
								}}
							>
								{UNITS.map((unit) => (
									<option key={unit} value={unit}>
										{unit}
									</option>
								))}
							</select>
						</label>
					</div>

					<div className="grid grid-cols-12 items-end gap-3">
						<label className="col-span-12 flex flex-col gap-1.5 sm:col-span-3">
							<span className="text-2xs font-medium text-base-content/70">
								Category
							</span>
							<select
								id={`item-${index}-category`}
								className="select select-bordered select-sm w-full"
								value={item.category}
								onChange={(e) => {
									if (isValidCategoryId(e.target.value)) {
										onFieldChange(id, "category", e.target.value);
									}
								}}
							>
								{CATEGORY_IDS.map((categoryId) => (
									<option key={categoryId} value={categoryId}>
										{CATEGORY_DISPLAY_NAMES[categoryId]}
									</option>
								))}
							</select>
						</label>

						<label className="col-span-12 flex flex-col gap-1.5 sm:col-span-4">
							<span className="text-2xs font-medium text-base-content/70">
								Subcategory
							</span>
							<select
								id={`item-${index}-subcategory`}
								className={`select select-sm w-full ${
									isProposed ? "select-warning" : "select-bordered"
								}`}
								value={subcategoryValue}
								onChange={(e) =>
									onFieldChange(id, "subcategory", e.target.value)
								}
							>
								{resolved === null && (
									<option value="" disabled>
										Select a subcategory
									</option>
								)}
								{options.map((option) => (
									<option key={option.name} value={option.name}>
										{option.name}
										{option.canonical ? "" : " — proposed"}
									</option>
								))}
							</select>
						</label>

						<label className="col-span-6 flex flex-col gap-1.5 sm:col-span-2">
							<span className="text-2xs font-medium text-base-content/70">
								Unit price
							</span>
							<input
								id={`item-${index}-unitPrice`}
								type="number"
								min={0}
								step={0.01}
								className="input input-bordered input-sm w-full font-mono"
								value={entry.unitInput}
								onChange={(e) => onPriceChange(id, "unit", e.target.value)}
								onBlur={() => onPriceBlur(id, "unit")}
							/>
						</label>

						<label className="col-span-6 flex flex-col gap-1.5 sm:col-span-2">
							<span className="text-2xs font-medium text-base-content/70">
								Line total
							</span>
							<input
								id={`item-${index}-totalPrice`}
								type="number"
								min={0}
								step={0.01}
								className="input input-bordered input-sm w-full font-mono"
								value={entry.totalInput}
								onChange={(e) => onPriceChange(id, "total", e.target.value)}
								onBlur={() => onPriceBlur(id, "total")}
							/>
						</label>

						<div className="col-span-12 flex justify-end sm:col-span-1">
							<button
								id={`item-${index}-remove`}
								type="button"
								className="btn btn-ghost btn-xs btn-square text-error"
								onClick={() => onRemove(id)}
								disabled={!canRemove}
								aria-label={`Remove item ${index + 1}`}
							>
								✕
							</button>
						</div>
					</div>

					{/* Per line, because a grocery receipt routinely carries something
					    that is not food. Flag, never drop — see #65. */}
					<label className="flex cursor-pointer flex-wrap items-center gap-2.5">
						<input
							id={`item-${index}-pantryRelevant`}
							type="checkbox"
							className="checkbox checkbox-xs"
							checked={!isFlagged}
							onChange={(e) =>
								onFieldChange(id, "pantryRelevant", e.target.checked)
							}
						/>
						<span className="text-2xs text-base-content/70">
							Counts as groceries
						</span>
						{isFlagged && (
							<>
								<span className="badge badge-warning badge-sm">
									Not groceries
								</span>
								<span className="w-full text-2xs text-base-content/85">
									Kept on the receipt and in its total, but left out of the
									grocery insights. Remove it with ✕ if it should not be here at
									all.
								</span>
							</>
						)}
					</label>

					{isProposed && (
						<div className="flex items-start gap-3 rounded-box border border-warning/40 bg-warning/10 px-3.5 py-3">
							<span className="badge badge-warning badge-sm mt-0.5 shrink-0">
								Proposed
							</span>
							<p className="text-xs text-base-content/85">
								<span className="font-mono">{subcategoryValue}</span> isn't a
								subcategory we've used before — the model suggested it for this
								item. Leave it and we'll offer it from now on, or pick one that
								already exists from the list.
							</p>
						</div>
					)}
				</div>
			</div>
		</li>
	);
}
