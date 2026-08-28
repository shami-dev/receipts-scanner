import { useState } from "react";
import type { ItemDragHandlers } from "~/hooks/use-receipt-draft";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import type {
	EditableItemField,
	PriceField,
	ReceiptItemDraft,
} from "~/lib/receipt-draft";
import {
	CATEGORY_IDS,
	canonicalizeSubcategory,
	isValidCategoryId,
	subcategoryOptions,
} from "~/lib/receipt-taxonomy";

interface ReceiptItemCardProps {
	entry: ReceiptItemDraft;
	/** Position in the list — drives the visible numbering and the drag order. */
	index: number;
	isDragging: boolean;
	isDropTarget: boolean;
	/** Index of the card being dragged, so the drop line can sit on the edge the
	 * item would actually land against. `null` when no drag is in progress. */
	draggedIndex: number | null;
	/** The receipt must keep at least one item. */
	canRemove: boolean;
	/** Subcategory names already stored, keyed by category id. Offered in the
	 * select alongside the canonical vocabulary, so a proposal accepted once
	 * stops being re-proposed. */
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

export function ReceiptItemCard({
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
}: ReceiptItemCardProps) {
	const { id, item } = entry;
	const label = `Item ${index + 1}`;
	// Only an explicit `false` flags a line: a draft written before relevance
	// existed carries nothing here, and "nobody judged" is not "not groceries".
	const isFlagged = item.pantryRelevant === false;
	// Chrome/Safari kill text selection inside any draggable ancestor, so the
	// card is only `draggable` while the handle itself is held (see #19).
	const [isHandleHeld, setIsHandleHeld] = useState(false);

	// The select is driven by the *canonicalised* name, not the draft's raw one.
	// A draft is stored as JSON and replayed later, so a line can arrive holding
	// `vegetables` while the options offer `Vegetables` — and a select whose
	// value matches no option falls back to the first one, silently re-filing
	// the line under whatever happens to sort first. Resolving here means the
	// value always matches an option, and the write boundary canonicalises to
	// the same name, so what is shown and what is stored cannot disagree.
	const resolved = canonicalizeSubcategory(item.category, item.subcategory);
	const subcategoryValue = resolved?.name ?? "";
	const isProposed = resolved?.canonical === false;

	// Canonical vocabulary for the chosen category, plus names already stored,
	// plus this line's own value — which may be neither, when Pass 2 proposed a
	// name the vocabulary has no room for yet. That case is shown rather than
	// coerced: the model finding a real gap is information, and silently
	// rewriting it to "Miscellaneous" would throw it away.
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
			className={`rounded-box border p-4 ${
				isFlagged
					? "border-warning bg-warning/10"
					: "border-base-300 bg-base-100"
			} ${isDragging ? "opacity-50" : ""} ${dropEdge}`}
		>
			<div className="mb-3 flex items-center gap-2">
				{/* Mouse-only reorder affordance — `drag-handle` is a bare marker
				    class with no CSS, kept as the historical hook (see #19). Hidden
				    from keyboard and AT since there is no keyboard reordering. */}
				<button
					type="button"
					tabIndex={-1}
					aria-hidden
					className="drag-handle btn btn-ghost btn-xs btn-square cursor-move"
					onMouseDown={() => setIsHandleHeld(true)}
					onMouseUp={() => setIsHandleHeld(false)}
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						fill="none"
						viewBox="0 0 24 24"
						strokeWidth={1.5}
						stroke="currentColor"
						className="h-5 w-5 text-base-content/40"
					>
						<title>Drag to reorder</title>
						<path
							strokeLinecap="round"
							strokeLinejoin="round"
							d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
						/>
					</svg>
				</button>
				<h3 className="font-medium text-sm">{label}</h3>
				{isFlagged && (
					<span className="badge badge-warning badge-sm">Not groceries</span>
				)}
				<button
					id={`item-${index}-remove`}
					type="button"
					className="btn btn-ghost btn-sm btn-square ml-auto text-error"
					onClick={() => onRemove(id)}
					disabled={!canRemove}
					aria-label={`Remove item ${index + 1}`}
				>
					×
				</button>
			</div>

			<div className="grid gap-3 sm:grid-cols-2">
				<label className="form-control sm:col-span-2">
					<span className="label-text mb-1">Product / raw name</span>
					<input
						id={`item-${index}-rawName`}
						type="text"
						className="input input-bordered input-sm w-full"
						value={item.rawName}
						onChange={(e) => onFieldChange(id, "rawName", e.target.value)}
					/>
				</label>

				<label className="form-control">
					<span className="label-text mb-1">Category</span>
					<select
						id={`item-${index}-category`}
						className="select select-bordered select-sm w-full"
						value={item.category}
						onChange={(e) => {
							// Every option comes from CATEGORY_IDS, so this narrows rather
							// than filters — but it keeps the taxonomy honest without a cast.
							if (isValidCategoryId(e.target.value)) {
								onFieldChange(id, "category", e.target.value);
							}
						}}
					>
						{CATEGORY_IDS.map((categoryId) => (
							<option key={categoryId} value={categoryId}>
								{categoryId}
							</option>
						))}
					</select>
				</label>

				<label className="form-control">
					<span className="label-text mb-1">Subcategory</span>
					<select
						id={`item-${index}-subcategory`}
						className={`select select-bordered select-sm w-full ${
							isProposed ? "select-warning" : ""
						}`}
						value={subcategoryValue}
						onChange={(e) => onFieldChange(id, "subcategory", e.target.value)}
					>
						{/* Only reachable from a legacy draft holding no subcategory at
						    all. Disabled and empty so the browser cannot quietly pick the
						    first real option on the user's behalf. */}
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
					{isProposed && (
						<span className="label-text mt-1 text-warning">
							Not in the standard list. Keep it to add it, or pick an existing
							name.
						</span>
					)}
				</label>

				<label className="form-control sm:col-span-2">
					<span className="label-text mb-1">Product type</span>
					<input
						id={`item-${index}-productType`}
						type="text"
						className="input input-bordered input-sm w-full"
						value={item.productType}
						onChange={(e) => onFieldChange(id, "productType", e.target.value)}
					/>
				</label>

				<div className="grid grid-cols-3 gap-3 sm:col-span-2">
					<label className="form-control">
						<span className="label-text mb-1">Qty</span>
						<input
							id={`item-${index}-quantity`}
							type="number"
							min={0}
							step={0.001}
							className="input input-bordered input-sm w-full"
							// A receipt that printed no quantity means one of the thing,
							// which is what gets stored — so show that rather than a
							// blank the user has to fill in.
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
					<label className="form-control">
						<span className="label-text mb-1">Unit (€)</span>
						<input
							id={`item-${index}-unitPrice`}
							type="number"
							min={0}
							step={0.01}
							className="input input-bordered input-sm w-full"
							value={entry.unitInput}
							onChange={(e) => onPriceChange(id, "unit", e.target.value)}
							onBlur={() => onPriceBlur(id, "unit")}
						/>
					</label>
					<label className="form-control">
						<span className="label-text mb-1">Total (€)</span>
						<input
							id={`item-${index}-totalPrice`}
							type="number"
							min={0}
							step={0.01}
							className="input input-bordered input-sm w-full"
							value={entry.totalInput}
							onChange={(e) => onPriceChange(id, "total", e.target.value)}
							onBlur={() => onPriceBlur(id, "total")}
						/>
					</label>
				</div>

				{/* Per line, because a grocery receipt routinely carries something
				    that is not food, and the Mirror's "60% of your Fruits spend is
				    bananas" is only true if a pair of socks is not in the
				    denominator. Flag, never drop: the line stays on the receipt at
				    its real price unless the user removes it with the × above. */}
				<label className="form-control sm:col-span-2 cursor-pointer">
					<span className="flex items-center gap-3">
						<input
							id={`item-${index}-pantryRelevant`}
							type="checkbox"
							className="checkbox checkbox-sm"
							checked={!isFlagged}
							onChange={(e) =>
								onFieldChange(id, "pantryRelevant", e.target.checked)
							}
						/>
						<span className="label-text">Counts as groceries</span>
					</span>
					{isFlagged && (
						<span className="label-text mt-1 text-warning">
							Kept on the receipt and in its total, but left out of the grocery
							insights. Remove it with × if it should not be here at all.
						</span>
					)}
				</label>
			</div>
		</li>
	);
}
