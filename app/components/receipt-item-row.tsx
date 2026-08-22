import type { ItemDragHandlers } from "~/hooks/use-receipt-draft";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import type { PriceField, ReceiptItemDraft } from "~/lib/receipt-draft";
import {
	CATEGORY_IDS,
	getSubcategoriesForCategory,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";

interface ReceiptItemRowProps {
	entry: ReceiptItemDraft;
	/** Position in the table — drives the visible numbering and the drag order. */
	index: number;
	isDragging: boolean;
	isDropTarget: boolean;
	/** The receipt must keep at least one item. */
	canRemove: boolean;
	onFieldChange: <Field extends keyof ExtractedReceiptItem>(
		id: number,
		field: Field,
		value: ExtractedReceiptItem[Field],
	) => void;
	onPriceChange: (id: number, field: PriceField, value: string) => void;
	onPriceBlur: (id: number, field: PriceField) => void;
	onRemove: (id: number) => void;
	drag: ItemDragHandlers;
}

/** Anything focusable inside the row must stay usable, so it cannot start a drag. */
function isInteractiveTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target.tagName === "INPUT" ||
		target.tagName === "SELECT" ||
		target.tagName === "BUTTON" ||
		target.closest("input, select, button") !== null
	);
}

export function ReceiptItemRow({
	entry,
	index,
	isDragging,
	isDropTarget,
	canRemove,
	onFieldChange,
	onPriceChange,
	onPriceBlur,
	onRemove,
	drag,
}: ReceiptItemRowProps) {
	const { id, item } = entry;
	const label = `Item ${index + 1}`;

	return (
		<tr
			draggable
			onDragStart={(e) => {
				if (isInteractiveTarget(e.target)) {
					e.preventDefault();
					return;
				}
				drag.onDragStart(index);
				e.dataTransfer.effectAllowed = "move";
			}}
			onDragOver={(e) => drag.onDragOver(e, index)}
			onDragLeave={drag.onDragLeave}
			onDrop={(e) => drag.onDrop(e, index)}
			onDragEnd={drag.onDragEnd}
			className={`${isDragging ? "opacity-50" : ""} ${
				isDropTarget ? "border-t-2 border-primary" : ""
			}`}
		>
			<td className="w-8 drag-handle cursor-move">
				<svg
					xmlns="http://www.w3.org/2000/svg"
					fill="none"
					viewBox="0 0 24 24"
					strokeWidth={1.5}
					stroke="currentColor"
					className="w-5 h-5 text-base-content/40"
					aria-label="Drag to reorder"
				>
					<title>Drag to reorder</title>
					<path
						strokeLinecap="round"
						strokeLinejoin="round"
						d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
					/>
				</svg>
			</td>
			<td>
				<input
					id={`item-${index}-rawName`}
					type="text"
					className="input input-bordered input-sm w-full min-w-24"
					value={item.rawName}
					onChange={(e) => onFieldChange(id, "rawName", e.target.value)}
					aria-label={`${label} raw name`}
				/>
			</td>
			<td>
				<select
					id={`item-${index}-category`}
					className="select select-bordered select-sm min-w-28"
					value={item.category}
					onChange={(e) => {
						// Every option comes from CATEGORY_IDS, so this narrows rather
						// than filters — but it keeps the taxonomy honest without a cast.
						if (isValidCategoryId(e.target.value)) {
							onFieldChange(id, "category", e.target.value);
						}
					}}
					aria-label={`${label} category`}
				>
					{CATEGORY_IDS.map((categoryId) => (
						<option key={categoryId} value={categoryId}>
							{categoryId}
						</option>
					))}
				</select>
			</td>
			<td>
				<input
					id={`item-${index}-subcategory`}
					type="text"
					className="input input-bordered input-sm w-full min-w-24"
					list={`subcategory-${index}`}
					value={item.subcategory}
					onChange={(e) => onFieldChange(id, "subcategory", e.target.value)}
					aria-label={`${label} subcategory`}
				/>
				<datalist id={`subcategory-${index}`}>
					{getSubcategoriesForCategory(item.category).map((s) => (
						<option key={s} value={s} />
					))}
				</datalist>
			</td>
			<td>
				<input
					id={`item-${index}-productType`}
					type="text"
					className="input input-bordered input-sm w-full min-w-20"
					value={item.productType}
					onChange={(e) => onFieldChange(id, "productType", e.target.value)}
					aria-label={`${label} product type`}
				/>
			</td>
			<td>
				<input
					id={`item-${index}-quantity`}
					type="number"
					min={0}
					step={0.001}
					className="input input-bordered input-sm w-20"
					value={item.quantity}
					onChange={(e) =>
						onFieldChange(
							id,
							"quantity",
							Number.parseFloat(e.target.value) || 0,
						)
					}
					aria-label={`${label} quantity`}
				/>
			</td>
			<td>
				<input
					id={`item-${index}-unitPrice`}
					type="number"
					min={0}
					step={0.01}
					className="input input-bordered input-sm w-20"
					value={entry.unitInput}
					onChange={(e) => onPriceChange(id, "unit", e.target.value)}
					onBlur={() => onPriceBlur(id, "unit")}
					aria-label={`${label} unit price`}
				/>
			</td>
			<td>
				<input
					id={`item-${index}-totalPrice`}
					type="number"
					min={0}
					step={0.01}
					className="input input-bordered input-sm w-20"
					value={entry.totalInput}
					onChange={(e) => onPriceChange(id, "total", e.target.value)}
					onBlur={() => onPriceBlur(id, "total")}
					aria-label={`${label} total price`}
				/>
			</td>
			<td>
				<button
					id={`item-${index}-remove`}
					type="button"
					className="btn btn-ghost btn-sm btn-square text-error"
					onClick={() => onRemove(id)}
					disabled={!canRemove}
					aria-label={`Remove item ${index + 1}`}
				>
					×
				</button>
			</td>
		</tr>
	);
}
