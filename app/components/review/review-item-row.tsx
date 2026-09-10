import { useId } from "react";
import { XIcon } from "~/components/icons";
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
	/** Position in the list — drives the row index shown and the Remove
	 * aria-label. */
	index: number;
	/** The receipt must keep at least one item. */
	canRemove: boolean;
	/** Subcategory names already stored, keyed by category id. */
	knownSubcategories: Record<string, string[]>;
	onFieldChange: <Field extends EditableItemField>(
		id: number,
		field: Field,
		value: ExtractedReceiptItem[Field],
	) => void;
	onQuantityChange: (id: number, value: string) => void;
	onQuantityBlur: (id: number) => void;
	onPriceChange: (id: number, field: PriceField, value: string) => void;
	onPriceBlur: (id: number, field: PriceField) => void;
	onRemove: (id: number) => void;
}

/**
 * One item, as a row in a `divide-y` list rather than a card — the density that
 * makes a 40-line receipt scannable. Carries every field the old card did,
 * including `productType` and the per-item groceries flag; the category select
 * renders `CATEGORY_DISPLAY_NAMES` rather than the raw ids the old card showed.
 *
 * Fields split into two stacks — what it is, and how much — so nothing is ever
 * squeezed to a sliver of a column the way Qty used to be, clipped to a single
 * glyph inside a shared 12-column grid. Reordering is gone too: it was
 * mouse-only, with no keyboard path, and never persisted past this form — the
 * DB has no column to hold item order. A `focus-within` wash marks whichever
 * row the user is actually typing into, since editing means glancing back and
 * forth between this list and the receipt photo beside it.
 *
 * The parent renders `<ul className="divide-y">`.
 */
export function ReviewItemRow({
	entry,
	index,
	canRemove,
	knownSubcategories,
	onFieldChange,
	onQuantityChange,
	onQuantityBlur,
	onPriceChange,
	onPriceBlur,
	onRemove,
}: ReviewItemRowProps) {
	const { id, item } = entry;
	// Only an explicit `false` flags a line: a draft written before relevance
	// existed carries nothing here, and "nobody judged" is not "not groceries".
	const isFlagged = item.pantryRelevant === false;

	// Canonicalised only to decide the proposed/warning state and to seed the
	// datalist's suggestions — the input itself is bound to the raw stored
	// value below. Canonicalising trims trailing whitespace, and doing that on
	// every keystroke would erase a just-typed trailing space before the next
	// word starts.
	const resolved = canonicalizeSubcategory(item.category, item.subcategory);
	const isProposed = resolved?.canonical === false;

	const options = subcategoryOptions(
		item.category,
		knownSubcategories[item.category] ?? [],
		item.subcategory,
	);

	// Each row needs its own datalist id — this component renders once per line
	// item, unlike the single Store field on the details panel.
	const subcategoryListId = useId();

	return (
		<li
			className={`border-l-2 border-l-transparent px-5 py-4 transition-colors focus-within:border-l-primary focus-within:bg-primary/5 ${
				isFlagged || isProposed ? "bg-warning/5" : ""
			}`}
		>
			<div className="flex items-start gap-3">
				<span
					aria-hidden
					className="shrink-0 pt-7 text-right text-2xs text-base-content/40 tabular-nums"
				>
					{index + 1}
				</span>

				<div className="grid min-w-0 grow grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
					<div className="flex flex-col gap-3">
						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium text-base-content/70">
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

						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium text-base-content/70">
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

						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium text-base-content/70">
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

						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium text-base-content/70">
								Subcategory
							</span>
							<input
								id={`item-${index}-subcategory`}
								type="text"
								list={subcategoryListId}
								className={`input input-sm w-full ${
									isProposed ? "input-warning" : "input-bordered"
								}`}
								placeholder="Type or pick a subcategory"
								value={item.subcategory}
								onChange={(e) =>
									onFieldChange(id, "subcategory", e.target.value)
								}
							/>
							<datalist id={subcategoryListId}>
								{options.map((option) => (
									<option key={option.name} value={option.name} />
								))}
							</datalist>
						</label>
					</div>

					<div className="flex flex-col gap-3">
						<div className="grid grid-cols-2 gap-3">
							<label className="flex flex-col gap-1.5">
								<span className="text-sm font-medium text-base-content/70">
									Qty
								</span>
								<input
									id={`item-${index}-quantity`}
									type="number"
									min={0}
									step={0.001}
									className="input input-bordered input-sm w-full font-mono"
									value={entry.quantityInput}
									onChange={(e) => onQuantityChange(id, e.target.value)}
									onBlur={() => onQuantityBlur(id)}
								/>
							</label>

							<label className="flex flex-col gap-1.5">
								<span className="text-sm font-medium text-base-content/70">
									Unit
								</span>
								<select
									id={`item-${index}-unit`}
									className="select select-bordered select-sm w-full"
									value={item.unit}
									onChange={(e) => {
										// Narrow rather than cast — mirrors the category select
										// above. Every option comes from `UNITS`, so this only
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

						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium text-base-content/70">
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

						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium text-base-content/70">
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
					</div>

					{/* Full width: the checkbox and remove control share a fixed
					    bottom bar so every row keeps the same shape regardless of
					    which fields above it grew (e.g. the flagged explainer). */}
					<div className="col-span-full flex items-center justify-between gap-3">
						{/* Per line, because a grocery receipt routinely carries
						    something that is not food. Flag, never drop — see #65. */}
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
							<span className="text-sm text-base-content/70">
								Counts as groceries
							</span>
							{isFlagged && (
								<span className="badge badge-warning badge-sm">
									Not groceries
								</span>
							)}
						</label>

						<button
							id={`item-${index}-remove`}
							type="button"
							className="btn btn-ghost btn-xs btn-square text-error"
							onClick={() => onRemove(id)}
							disabled={!canRemove}
							aria-label={`Remove item ${index + 1}`}
						>
							<XIcon aria-hidden className="h-4 w-4" />
						</button>
					</div>

					{/* 14px, not the 13px the ambient method notes elsewhere use: this
					 * appears only in response to the user flagging the item, explains
					 * what that flag just did, and reads as a pair with the 14px
					 * "Counts as groceries" label directly above it. */}
					{isFlagged && (
						<p className="col-span-full text-sm text-base-content/85">
							Kept on the receipt and in its total, but left out of the grocery
							insights. Use the ✕ button if it should not be here at all.
						</p>
					)}

					{isProposed && (
						<div className="col-span-full flex items-start gap-3 rounded-box border border-warning/40 bg-warning/10 px-3.5 py-3">
							<span className="badge badge-warning badge-sm mt-0.5 shrink-0">
								Proposed
							</span>
							<p className="text-xs text-base-content/85">
								"{item.subcategory}" isn't a subcategory we've used before.
								Leave it and we'll offer it from now on, or pick one that
								already exists from the list. Match the style of the existing
								list, e.g. "Frozen Meals" — the spelling you save is the one
								everyone sees from now on.
							</p>
						</div>
					)}
				</div>
			</div>
		</li>
	);
}
