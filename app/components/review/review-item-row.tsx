import { useEffect, useState } from "react";
import { CaretDownIcon, CheckIcon, WarningIcon } from "~/components/icons";
import { Combobox } from "~/components/ui/combobox";
import { formatCurrency } from "~/lib/format";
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
	FALLBACK_SUBCATEGORY,
	isValidCategoryId,
	subcategoryIdFor,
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
	/** Product type names already stored, keyed by the subcategory's own id
	 * (`subcategoryIdFor`). */
	knownProductTypes: Record<string, string[]>;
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
	/** Progressive disclosure: collapse to a one-glance summary and open the
	 * fields only for a flagged, empty or malformed line. Off for the saved-
	 * receipt editor, which is all editing. */
	collapsible?: boolean;
	/** For the collapsed summary's price. */
	currency?: string;
}

const VALID_QUANTITY = /^\d+(\.\d{1,3})?$/;
const VALID_PRICE = /^\d+(\.\d{1,2})?$/;

/**
 * One item, as a row in a `divide-y` list rather than a card — the density that
 * makes a 40-line receipt scannable. Carries every field the old card did,
 * including `productType` and the per-item food flag; the category select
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
	knownProductTypes,
	onFieldChange,
	onQuantityChange,
	onQuantityBlur,
	onPriceChange,
	onPriceBlur,
	onRemove,
	collapsible = false,
	currency = "EUR",
}: ReviewItemRowProps) {
	const { id, item } = entry;
	// Only an explicit `false` flags a line as non-food: a draft written before
	// this existed carries nothing here, and "nobody judged" is not "non-food".
	const isFlagged = item.pantryRelevant === false;

	// Canonicalised only to decide the proposed/warning state and to seed the
	// suggestion list — the input itself is bound to the raw stored value
	// below. Canonicalising trims trailing whitespace, and doing that on every
	// keystroke would erase a just-typed trailing space before the next word
	// starts.
	const resolved = canonicalizeSubcategory(item.category, item.subcategory);
	const isProposed = resolved?.canonical === false;

	const options = subcategoryOptions(
		item.category,
		knownSubcategories[item.category] ?? [],
		item.subcategory,
	);

	// The product-type bucket to suggest from is keyed by the *subcategory's*
	// own id, derived the same way `resolveProduct` derives it at save time —
	// so what's offered here always matches what Save will actually write to.
	const subcategoryDbId = subcategoryIdFor(
		item.category,
		resolved?.name ?? FALLBACK_SUBCATEGORY,
	);
	const productTypeOptions = knownProductTypes[subcategoryDbId] ?? [];

	// Progressive disclosure. The fields stay mounted while collapsed so the
	// draft and combobox state survive, which is only safe while they are valid
	// — a hidden invalid number input would block Save with no visible message.
	// So a blank name or a malformed number forces the row open (and its toggle
	// off); a flagged line starts open, and opens if it becomes flagged, but the
	// user can still fold it away once read.
	const needsAttention = isFlagged || isProposed;
	const invalid =
		item.rawName.trim() === "" ||
		(entry.quantityInput.trim() !== "" &&
			!VALID_QUANTITY.test(entry.quantityInput.trim())) ||
		(entry.unitInput.trim() !== "" &&
			!VALID_PRICE.test(entry.unitInput.trim())) ||
		(entry.totalInput.trim() !== "" &&
			!VALID_PRICE.test(entry.totalInput.trim()));
	const [open, setOpen] = useState(needsAttention || invalid);
	useEffect(() => {
		if (needsAttention || invalid) setOpen(true);
	}, [needsAttention, invalid]);
	const expanded = !collapsible || open;

	const priceText = VALID_PRICE.test(entry.totalInput.trim())
		? formatCurrency(Math.round(Number(entry.totalInput) * 100), currency)
		: "—";
	const productType = item.productType.trim();
	const printedName = item.rawName.trim();
	const categoryPath = [
		CATEGORY_DISPLAY_NAMES[item.category],
		item.subcategory.trim(),
	]
		.filter(Boolean)
		.join(" → ");

	return (
		<li
			// The left edge is the row's state: amber when it needs a look, and
			// primary while a field inside is being edited (a clicked summary
			// button doesn't count, and a warning edge is never painted over).
			className={`border-l-2 ${
				needsAttention
					? "border-l-warning bg-warning/5"
					: "border-l-transparent has-[input:focus,select:focus]:border-l-primary"
			} ${collapsible ? "" : "px-5 py-4"} transition-colors has-[input:focus,select:focus]:bg-primary/5`}
		>
			{collapsible && (
				<button
					type="button"
					aria-expanded={open}
					aria-controls={`item-${index}-fields`}
					disabled={invalid}
					onClick={() => setOpen((v) => !v)}
					className="focus-ring-inset flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-wash disabled:cursor-default disabled:hover:bg-transparent"
				>
					<span
						aria-hidden="true"
						className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
							needsAttention
								? "border-warning/60 bg-warning/10 text-warning"
								: "border-success/60 bg-success/10 text-success"
						}`}
					>
						{needsAttention ? (
							<WarningIcon className="h-3 w-3" />
						) : (
							<CheckIcon className="h-3 w-3" />
						)}
					</span>
					<span className="flex min-w-0 flex-1 flex-col">
						<span className="break-words font-medium text-sm">
							{productType || printedName || "New item"}
						</span>
						<span className="break-words text-xs text-base-content/70">
							{[productType ? printedName : "", categoryPath]
								.filter(Boolean)
								.join(" · ")}
						</span>
					</span>
					<span className="shrink-0 font-mono text-sm font-medium">
						{priceText}
					</span>
					{!invalid && (
						<CaretDownIcon
							aria-hidden="true"
							className={`h-4 w-4 shrink-0 text-base-content/70 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
						/>
					)}
				</button>
			)}
			<div
				id={`item-${index}-fields`}
				hidden={!expanded}
				className={`grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 ${collapsible ? "px-5 pb-4" : ""}`}
			>
				<div className="flex flex-col gap-3">
					<label className="flex flex-col gap-2">
						<span className="text-sm font-medium text-base-content/70">
							{`Item ${index + 1}`}
						</span>
						<input
							id={`item-${index}-rawName`}
							type="text"
							className="input input-bordered input-sm w-full"
							value={item.rawName}
							onChange={(e) => onFieldChange(id, "rawName", e.target.value)}
						/>
					</label>

					<label
						className="flex flex-col gap-2"
						htmlFor={`item-${index}-productType`}
					>
						<span className="text-sm font-medium text-base-content/70">
							Product type
						</span>
						<Combobox
							id={`item-${index}-productType`}
							value={item.productType}
							options={productTypeOptions}
							onChange={(value) => onFieldChange(id, "productType", value)}
							emptyMessage="No product types saved for this subcategory yet"
						/>
					</label>

					<label className="flex flex-col gap-2">
						<span className="text-sm font-medium text-base-content/70">
							Category
						</span>
						<select
							id={`item-${index}-category`}
							className="select select-bordered select-sm w-full cursor-pointer"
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

					<label
						className="flex flex-col gap-2"
						htmlFor={`item-${index}-subcategory`}
					>
						<span className="text-sm font-medium text-base-content/70">
							Subcategory
						</span>
						<Combobox
							id={`item-${index}-subcategory`}
							value={item.subcategory}
							options={options.map((option) => option.name)}
							onChange={(value) => onFieldChange(id, "subcategory", value)}
							placeholder="Type or pick a subcategory"
							warning={isProposed}
						/>
					</label>
				</div>

				<div className="flex flex-col gap-3">
					<div className="grid grid-cols-2 gap-3">
						<label className="flex flex-col gap-2">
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

						<label className="flex flex-col gap-2">
							<span className="text-sm font-medium text-base-content/70">
								Unit
							</span>
							<select
								id={`item-${index}-unit`}
								className="select select-bordered select-sm w-full cursor-pointer"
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

					<label className="flex flex-col gap-2">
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

					<label className="flex flex-col gap-2">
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

				{/* Per line, because a grocery receipt routinely carries something
				    that is not food. This app tracks food only — flag, never force
				    a removal. The question is only asked of a line that is already
				    flagged non-food (the scan's guess, or the user's own): a food
				    line is not quizzed, it just has a quiet way to say otherwise. */}
				{isFlagged && (
					<fieldset className="col-span-full flex flex-col gap-2">
						<legend className="mb-2 text-sm font-medium text-base-content/70">
							Is this food or drink?
						</legend>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<label className="flex cursor-pointer items-start gap-3 rounded-box border border-hairline px-4 py-3 has-[:checked]:border-success/60 has-[:checked]:bg-success/10">
								<input
									id={`item-${index}-pantryRelevant`}
									type="radio"
									name={`item-${index}-food`}
									className="radio radio-sm radio-success mt-0.5"
									checked={false}
									onChange={() => onFieldChange(id, "pantryRelevant", true)}
								/>
								<span className="flex flex-col">
									<span className="text-sm font-medium">Food or drink</span>
									<span className="text-xs text-base-content/70">
										Counts toward your food insights
									</span>
								</span>
							</label>
							<label className="flex cursor-pointer items-start gap-3 rounded-box border border-hairline px-4 py-3 has-[:checked]:border-warning/60 has-[:checked]:bg-warning/10">
								<input
									id={`item-${index}-nonFood`}
									type="radio"
									name={`item-${index}-food`}
									className="radio radio-sm radio-warning mt-0.5"
									checked
									onChange={() => onFieldChange(id, "pantryRelevant", false)}
								/>
								<span className="flex flex-col">
									<span className="text-sm font-medium">Non-food</span>
									<span className="text-xs text-base-content/70">
										Stays in the total, left out of food insights
									</span>
								</span>
							</label>
						</div>
					</fieldset>
				)}

				<div className="col-span-full flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
					<button
						id={`item-${index}-remove`}
						type="button"
						className="btn btn-ghost btn-sm text-error"
						onClick={() => onRemove(id)}
						disabled={!canRemove}
					>
						Remove item
					</button>
					{!isFlagged && (
						<button
							id={`item-${index}-notFood`}
							type="button"
							className="text-link focus-ring text-sm"
							onClick={() => onFieldChange(id, "pantryRelevant", false)}
						>
							Not food or drink?
						</button>
					)}
				</div>

				{isProposed && (
					<div className="col-span-full flex items-start gap-3 rounded-box border border-warning/40 bg-warning/10 px-4 py-3">
						<span className="badge badge-warning badge-sm mt-0.5 shrink-0">
							Proposed
						</span>
						<p className="text-xs text-base-content/85">
							"{item.subcategory}" is a new subcategory. Keep it, or pick an
							existing one from the list.
						</p>
					</div>
				)}
			</div>
		</li>
	);
}
