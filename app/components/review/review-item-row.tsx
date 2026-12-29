import {
	type ComponentProps,
	useEffect,
	useLayoutEffect,
	useState,
} from "react";
import {
	CaretDownIcon,
	CheckIcon,
	ExclamationMarkIcon,
	XIcon,
} from "~/components/icons";
import {
	itemRowId,
	SEARCH_MATCH,
	SearchMatchLabel,
} from "~/components/receipts/search-match";
import { ItemSummary } from "~/components/review/item-summary";
import { ProductTypeInput } from "~/components/review/product-type-input";
import { SizeInput } from "~/components/review/size-input";
import { Badge } from "~/components/ui/badge";
import { describeCount } from "~/lib/format";
import {
	formatLinePrice,
	lineDiscountCents,
	lineDiscountHint,
} from "~/lib/line-discount";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	isLastPackSize,
	isPackSizeReadable,
	packSizeInput,
	pricePerMeasureText,
	showsSize,
} from "~/lib/pack-size";
import { type AddedNames, homeOfProduct } from "~/lib/product-filing";
import { listedNamesIn, listedProductNamed } from "~/lib/product-list";
import {
	type EditableItemField,
	inputToCents,
	isPricedPerMeasure,
	type PriceField,
	type ReceiptItemDraft,
} from "~/lib/receipt-draft";
import {
	type ManualItemField,
	missingItemFields,
} from "~/lib/receipt-draft-validation";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	type CategoryId,
	canonicalizeSubcategory,
	getSubcategoriesForCategory,
	isValidCategoryId,
	subcategoryIdFor,
} from "~/lib/receipt-taxonomy";
import { isMeasuredUnit } from "~/lib/reconciliation";
import { sizeSuggestions, unlikelySize } from "~/lib/size-help";

interface ReviewItemRowProps {
	entry: ReceiptItemDraft;
	/** Position in the list — drives the row index shown and the Remove
	 * aria-label. */
	index: number;
	/** The receipt must keep at least one item. */
	canRemove: boolean;
	/** The products this account has added to the list. */
	addedProducts: AddedNames;
	onFieldChange: <Field extends EditableItemField>(
		id: number,
		field: Field,
		value: ExtractedReceiptItem[Field],
	) => void;
	onQuantityChange: (id: number, value: string) => void;
	onQuantityBlur: (id: number) => void;
	onPackSizeChange: (id: number, value: string) => void;
	onPackSizeBlur: (id: number) => void;
	onPriceChange: (id: number, field: PriceField, value: string) => void;
	onPriceBlur: (id: number, field: PriceField) => void;
	onRemove: (id: number) => void;
	/** Puts the line back at its undiscounted price (`removeItemDiscount`). */
	onRemoveDiscount: (id: number) => void;
	/** Set when the user's other receipts have this item and could take the
	 * same change (`otherReceiptsToChange`): on how many, and the user's answer. */
	elsewhere?: {
		receiptCount: number;
		change: boolean;
		onChange: (id: number, change: boolean) => void;
	};
	/** For the collapsed summary's price and the discount hint. */
	currency?: string;
	/** Set on an item the user searched for: how far from the top it scrolls
	 * to (`clearOfPinnedPhoto`). */
	searchMatch?: string;
}

const VALID_QUANTITY = /^\d+(\.\d{1,3})?$/;
const VALID_PRICE = /^\d+(\.\d{1,2})?$/;

const MISSING_LABEL: Record<ManualItemField, string> = {
	name: "name",
	quantity: "quantity",
	price: "price",
	category: "category",
	subcategory: "subcategory",
	productType: "product type",
};

/**
 * Money and quantity are typed as text, not `type="number"`: a number input
 * renders its value in the browser's own locale — `3,00` on a Portuguese
 * machine — beside a summary that says `€3.00`, and nudges the value on a
 * stray scroll. `inputMode="decimal"` still brings up the numeric keypad, and
 * a typed comma is read as the decimal point it was meant as.
 */
function toDecimalText(value: string): string {
	return value.replace(",", ".");
}

/**
 * A native `<select>` wearing the same caret as `Combobox` — daisyUI draws its
 * own gradient chevron, which sat beside the combobox's glyph as a second,
 * different dropdown arrow in the same form. `placeholderShown` dims the text
 * to match an empty combobox's placeholder while nothing is chosen.
 */
function Select({
	placeholderShown = false,
	children,
	...props
}: ComponentProps<"select"> & { placeholderShown?: boolean }) {
	return (
		<span className="relative block">
			<select
				{...props}
				className={`select select-bordered select-sm w-full cursor-pointer bg-none pr-9 ${
					placeholderShown ? "text-base-content/70" : ""
				}`}
			>
				{children}
			</select>
			<span className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-1 flex h-7 w-7 items-center justify-center text-base-content/50">
				<CaretDownIcon aria-hidden className="h-3 w-3" />
			</span>
		</span>
	);
}

/** "name, price and category" — the collapsed summary's to-do line. */
function listMissing(missing: ManualItemField[]): string {
	const labels = missing.map((field) => MISSING_LABEL[field]);
	return labels.length > 1
		? `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`
		: (labels[0] ?? "");
}

/**
 * One item, as a row in a `divide-y` list rather than a card — the density that
 * makes a 40-line receipt scannable. Carries every field the old card did,
 * including `productType`; the category select renders `CATEGORY_DISPLAY_NAMES`
 * rather than the raw ids the old card showed.
 *
 * Every row folds to a one-glance summary, on a new scan and in the
 * saved-receipt editor alike: correcting a receipt starts with finding the
 * one item that is wrong, which a page of open forms makes hard.
 *
 * Fields split into two stacks — what it is, and how much — so nothing is ever
 * squeezed to a sliver of a column the way Qty used to be, clipped to a single
 * glyph inside a shared 12-column grid. Reordering is gone too: it was
 * mouse-only, with no keyboard path, and never persisted past this form — the
 * DB has no column to hold item order.
 *
 * The row's status is a three-way tone, not a binary flag: `warning` is a
 * real defect (a blank name, an unparseable number) and is the only thing
 * that forces the row open on load — a missing subcategory is one, since the
 * list is closed and Save waits for a pick; `info` is the model's own call
 * that the item is not food — worth knowing but not blocking; `success` is a
 * clean or acknowledged line. Acknowledging writes nothing back on its own
 * (session-only — a reload starts every row unjudged again): a plain "I
 * reviewed" checkbox, never a radio, since keeping a line is never destructive
 * and there's nothing to confirm. Non-food gets a "Not food" badge beside the
 * item name in the collapsed summary, with its checkbox full width below both
 * field stacks (a call about the whole line, not one field). Ticking it turns
 * the badge green with a check rather than removing it, so the summary keeps
 * its height and the checkbox stays under the pointer. Removing a
 * line is a separate, always-available "Remove item" link — level with
 * Subcategory, or on a non-food line across from that checkbox — on every
 * line, food or not, with its own yes/no rather than a second option paired
 * with keeping it.
 *
 * How much was bought takes two fields for any food: Qty is how many, Size how
 * much in each. Two 300 ml bottles are 2 and 300 ml, and bananas off the scales
 * are 1 and 0.514 kg. There is no unit to choose: the size says it, and
 * `updateItemPackSizeInput` works out which way the item was sold. The price
 * beside the total is then per kg, and its label says so.
 *
 * A row the user added by hand (`entry.manual`) is typed from the paper, not
 * checked against a reading, so it gets a shorter form — name, product type,
 * quantity, size, line total, category, subcategory — with every field
 * starting empty but quantity (1). Product type is the same field a scanned row has: with no model to
 * label the line, only the user can name what it is. Unit price is derived
 * from the total; asking for it would be busywork. It stays
 * `warning` until a name, a positive quantity, a price, a category and a
 * subcategory are all filled (`missingItemFields`), and Save refuses it
 * until then.
 *
 * The summary button carries a persistent `bg-wash` while its own fields are
 * open — otherwise, toggling one row among many gives no lasting sign of
 * which row it was once the list has reflowed around it; the caret alone
 * isn't enough once that row has scrolled away from wherever you clicked.
 *
 * The parent renders `<ul className="divide-y">`.
 */
export function ReviewItemRow({
	entry,
	index,
	canRemove,
	addedProducts,
	onFieldChange,
	onQuantityChange,
	onQuantityBlur,
	onPackSizeChange,
	onPackSizeBlur,
	onPriceChange,
	onPriceBlur,
	onRemove,
	onRemoveDiscount,
	elsewhere,
	currency = "EUR",
	searchMatch,
}: ReviewItemRowProps) {
	const { id, item } = entry;
	// Only an explicit `false` flags a line as non-food: a draft written before
	// this existed carries nothing here, and "nobody judged" is not "non-food".
	const isFlagged = item.pantryRelevant === false;

	// The list's own spelling of the current subcategory, or null when none is
	// chosen yet (or the one held isn't on this category's list) — then the
	// select shows its placeholder and the row stays open until one is picked.
	const subcategory = canonicalizeSubcategory(item.category, item.subcategory);
	const offered: readonly string[] = getSubcategoriesForCategory(item.category);
	// A retired one is offered to the item that has it, and to no other.
	const subcategoryNames =
		subcategory === null || offered.includes(subcategory)
			? offered
			: [...offered, subcategory];

	const productTypeOptions = subcategory
		? [
				...listedNamesIn(item.category, subcategory),
				...(addedProducts[subcategoryIdFor(item.category, subcategory)] ?? []),
			]
		: [];
	const listed = listedProductNamed(item.productType);

	// A product has one home, and Save files it there. So naming one moves the
	// item to it, and moving the item somewhere else says it isn't that product.
	const goToHomeOf = (name: string) => {
		const home = homeOfProduct(name, addedProducts);
		if (!home) return;
		onFieldChange(id, "category", home.category);
		onFieldChange(id, "subcategory", home.subcategory);
	};
	const setCategory = (category: CategoryId) => {
		onFieldChange(id, "category", category);
		if (listed && listed.category !== category) {
			onFieldChange(id, "productType", "");
		}
	};
	const setSubcategory = (name: string) => {
		onFieldChange(id, "subcategory", name);
		if (listed && listed.subcategory !== name) {
			onFieldChange(id, "productType", "");
		}
	};

	const manual = entry.manual != null;
	const missing = missingItemFields(entry);

	// The size is one text field with a unit in it, so it doesn't read until
	// it's nearly finished; it is only judged once the user has left it.
	const [typingSize, setTypingSize] = useState(false);
	const sizeUnreadable = !typingSize && !isPackSizeReadable(item);

	const invalid =
		missing.length > 0 ||
		sizeUnreadable ||
		item.rawName.trim() === "" ||
		(entry.quantityInput.trim() !== "" &&
			!VALID_QUANTITY.test(entry.quantityInput.trim())) ||
		(entry.unitInput.trim() !== "" &&
			!VALID_PRICE.test(entry.unitInput.trim())) ||
		(entry.totalInput.trim() !== "" &&
			!VALID_PRICE.test(entry.totalInput.trim()));

	// `createEmptyItem` (`receipt-draft.ts`) has to give a freshly added row
	// some valid `CategoryId` — "OTHER" — since nothing downstream (Save's
	// `isValidCategoryId` check, the taxonomy walk at the write boundary)
	// accepts an unset one. But showing that default as already chosen would
	// read as a pick nobody made, so the select shows a placeholder until the
	// draft records a real choice.
	const categoryChosen = entry.manual?.categoryChosen ?? true;

	// A non-food line isn't a decision that blocks anything — it's the model's
	// own call, shown for information.
	// Only an actually invalid field forces the row open on load (and again
	// whenever the row turns invalid), but it can still be closed — the
	// summary keeps the warning ring, and Save names the row if it blocks.
	const [open, setOpen] = useState(invalid);
	useEffect(() => {
		if (invalid) setOpen(true);
	}, [invalid]);
	// A link straight to this item (`itemRowId`) opens it. After mounting, as
	// the server never sees that part of the address, and by the place it had
	// then: removing an item above moves the others up.
	const [startIndex] = useState(index);
	useLayoutEffect(() => {
		if (window.location.hash === `#${itemRowId(startIndex)}`) setOpen(true);
	}, [startIndex]);

	// "Look right." records that the user has seen and accepted the model's
	// call — it writes nothing back (the subcategory text and the pantry flag
	// are already correct), it just clears the row's own attention signal.
	// Session-only: a reload starts every row unacknowledged again, same as
	// `open` above.
	const [acknowledged, setAcknowledged] = useState(false);
	// "Remove item" doesn't remove on the spot — a receipt line is one click
	// away from an unconfirmed delete, so it swaps to a yes/no in the same
	// spot rather than acting immediately.
	const [confirmingRemove, setConfirmingRemove] = useState(false);
	// Non-food is about the whole line, not one field, so its badge and
	// checkbox live at the row level (col-span-full, below the two stacks).
	const needsAttention = isFlagged && !acknowledged;

	// Three-way status, not a binary flag: `warning` is a real defect (a blank
	// name, an unparseable number), `info` is worth knowing but not yet
	// acknowledged, `success` is a clean or acknowledged line.
	const tone: "success" | "info" | "warning" = invalid
		? "warning"
		: needsAttention
			? "info"
			: "success";
	const TONE_CIRCLE = {
		success: "border-success/60 bg-success/10 text-success",
		info: "border-info/60 bg-info/10 text-info",
		warning: "border-warning/60 bg-warning/10 text-warning",
	} as const;
	// Only `warning` washes the whole row — a blank name or an unparseable
	// number is a real error wherever it sits. `info` doesn't wash the row:
	// non-food highlights its own full-width strip below both stacks — never
	// the whole row, since it's a settle-or-remove nudge rather than a
	// receipt-wide problem.
	const TONE_ROW_TINT = {
		success: "",
		info: "",
		warning: "bg-warning/5",
	} as const;

	// A discount stays on the line through an edit to its total
	// (`setPriceCents`), so the summary and the hint under the total field
	// both show what was taken off and from what.
	const discountCents = lineDiscountCents(item);
	const { priceText, discountText } = VALID_PRICE.test(entry.totalInput.trim())
		? formatLinePrice(inputToCents(entry.totalInput), discountCents, currency)
		: { priceText: "—", discountText: undefined };
	const discountHint = lineDiscountHint(
		item.totalPriceCents,
		discountCents,
		currency,
	);
	const productType = item.productType.trim();
	const printedName = item.rawName.trim();
	const categoryPath = [
		categoryChosen ? CATEGORY_DISPLAY_NAMES[item.category] : "",
		item.subcategory.trim(),
	]
		.filter(Boolean)
		.join(" → ");
	// The badges outlive the acknowledgement: ticking "I reviewed" turns them
	// green with a check rather than removing them. Removing them shrank the
	// summary above the open fields, so the checkbox just clicked jumped up out
	// from under the pointer — and the row lost the record of what was looked at.
	const showBadges = isFlagged;
	const badgeTone = acknowledged ? "success" : "info";
	const badgeIcon = acknowledged ? (
		<CheckIcon aria-hidden className="h-3 w-3" />
	) : undefined;

	const quantityField = (
		<label className="flex flex-col gap-2">
			<span className="text-sm font-medium text-base-content/70">Qty</span>
			<input
				id={`item-${index}-quantity`}
				type="text"
				inputMode="decimal"
				autoComplete="off"
				placeholder={manual ? "1" : undefined}
				className="input input-bordered input-sm w-full font-mono"
				value={entry.quantityInput}
				onChange={(e) => onQuantityChange(id, toDecimalText(e.target.value))}
				onBlur={() => onQuantityBlur(id)}
			/>
		</label>
	);
	// How much one of them holds, beside how many were bought. It starts out as
	// the weight on the receipt, the size typed last time or the one in the
	// name, until something is typed here.
	const weighed = isMeasuredUnit(item.unit);
	const unlikely = unlikelySize(item, currency);
	const sizeNote = sizeUnreadable
		? "Use a weight, volume or count, like 500 g or 12 pieces"
		: (unlikely?.message ??
			[
				// Sold by weight, the price field already says it; a hand-added row
				// has no such field.
				!weighed || manual ? pricePerMeasureText(item, currency) : undefined,
				isLastPackSize(item) ? "Same size as last time" : undefined,
			]
				.filter(Boolean)
				.join(" · "));
	const sizeField = showsSize(item) ? (
		<div className="flex flex-col gap-2">
			<label
				htmlFor={`item-${index}-size`}
				className="text-sm font-medium text-base-content/70"
			>
				Size
			</label>
			<SizeInput
				id={`item-${index}-size`}
				value={packSizeInput(item)}
				suggestions={sizeSuggestions(packSizeInput(item), item)}
				onChange={(value) => onPackSizeChange(id, value)}
				onFocus={() => setTypingSize(true)}
				onBlur={() => {
					setTypingSize(false);
					onPackSizeBlur(id);
				}}
				invalid={sizeUnreadable}
				describedBy={sizeNote ? `item-${index}-size-note` : undefined}
			/>
			{sizeNote && (
				<span
					id={`item-${index}-size-note`}
					className={`text-pretty text-xs ${
						unlikely && !sizeUnreadable
							? "text-warning"
							: "text-base-content/70"
					}`}
				>
					{sizeNote}
				</span>
			)}
			{unlikely && !sizeUnreadable && (
				<button
					type="button"
					aria-label={`Use ${unlikely.suggestion} as the size of item ${index + 1}`}
					className="text-link focus-ring self-start text-xs"
					onClick={() => {
						onPackSizeChange(id, unlikely.suggestion);
						onPackSizeBlur(id);
					}}
				>
					Use {unlikely.suggestion}
				</button>
			)}
		</div>
	) : null;
	const unitPriceField = (
		<label className="flex flex-col gap-2">
			<span className="text-sm font-medium text-base-content/70">
				{isPricedPerMeasure(item) ? `Price per ${item.unit}` : "Unit price"}
			</span>
			<input
				id={`item-${index}-unitPrice`}
				type="text"
				inputMode="decimal"
				autoComplete="off"
				className="input input-bordered input-sm w-full font-mono"
				value={entry.unitInput}
				onChange={(e) =>
					onPriceChange(id, "unit", toDecimalText(e.target.value))
				}
				onBlur={() => onPriceBlur(id, "unit")}
			/>
		</label>
	);
	// The hint sits outside the label, so it describes the input rather than
	// becoming part of its name.
	const totalField = (
		<div className="flex flex-col gap-2">
			<label
				htmlFor={`item-${index}-totalPrice`}
				className="text-sm font-medium text-base-content/70"
			>
				Item total
			</label>
			<input
				id={`item-${index}-totalPrice`}
				type="text"
				inputMode="decimal"
				autoComplete="off"
				placeholder={manual ? "0.00" : undefined}
				className="input input-bordered input-sm w-full font-mono"
				value={entry.totalInput}
				onChange={(e) =>
					onPriceChange(id, "total", toDecimalText(e.target.value))
				}
				onBlur={() => onPriceBlur(id, "total")}
				aria-describedby={
					discountHint ? `item-${index}-discount-hint` : undefined
				}
			/>
		</div>
	);
	// "Remove discount" for a saving the scan read as taken off at the till when
	// the receipt only reported it (Continente's POUPANCA): no other field can
	// clear a line's discount. Under both prices, across the full width, as half
	// of it is too narrow for a sentence.
	const discountRow = discountHint ? (
		<div className="col-span-full flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
			<span
				id={`item-${index}-discount-hint`}
				className="text-xs text-base-content/70"
			>
				{discountHint}
			</span>
			<button
				type="button"
				aria-label={`Remove discount from item ${index + 1}`}
				className="text-link focus-ring text-xs"
				onClick={() => onRemoveDiscount(id)}
			>
				Remove discount
			</button>
		</div>
	) : null;

	// On every line — food or not — so removing one is never buried behind a
	// reason-specific control. Confirms in place rather than acting on the
	// first click: a receipt line is one click away from an unconfirmed
	// delete. It sits level with Subcategory at the foot of the right stack,
	// except on a non-food line, where it shares the full-width footer with
	// that line's "I reviewed" checkbox — stacked, the two sat on separate
	// lines at opposite edges and read as misaligned.
	const removePlacement = isFlagged ? "ml-auto" : "self-end sm:mt-auto";
	const removeControl = confirmingRemove ? (
		<div
			className={`flex items-center justify-end gap-2 text-sm ${removePlacement}`}
		>
			<span className="text-base-content/70">Remove this item?</span>
			<button
				type="button"
				aria-label="Confirm removal"
				className="btn btn-square btn-ghost btn-xs"
				onClick={() => onRemove(id)}
			>
				<CheckIcon aria-hidden className="h-4 w-4" />
			</button>
			<button
				type="button"
				aria-label="Cancel removal"
				className="btn btn-square btn-ghost btn-xs"
				onClick={() => setConfirmingRemove(false)}
			>
				<XIcon aria-hidden className="h-4 w-4" />
			</button>
		</div>
	) : (
		<button
			type="button"
			className={`text-link focus-ring text-sm disabled:cursor-not-allowed disabled:opacity-50 ${removePlacement}`}
			onClick={() => setConfirmingRemove(true)}
			disabled={!canRemove}
		>
			Remove item
		</button>
	);

	return (
		<li
			id={itemRowId(index)}
			data-search-match={searchMatch !== undefined || undefined}
			className={
				searchMatch === undefined
					? TONE_ROW_TINT[tone]
					: `${SEARCH_MATCH} ${searchMatch}`
			}
		>
			{searchMatch !== undefined && <SearchMatchLabel />}
			<button
				type="button"
				aria-expanded={open}
				aria-controls={`item-${index}-fields`}
				onClick={() => setOpen((v) => !v)}
				className={`focus-ring-inset flex w-full cursor-pointer items-start gap-3 px-5 py-4 text-left transition-colors hover:bg-wash ${
					open ? "bg-wash" : ""
				}`}
			>
				{/* One glyph style throughout — a small shape (never itself a
				    circle, a triangle or any other shape with a border of
				    its own) centered in our own thin-bordered ring, so
				    every tone reads at the same weight. Phosphor's own
				    "Warning" (a triangle) and "Info" (a filled ring with a
				    dot) both have that problem — nested in this wrapper
				    they draw two outlines instead of one, and standalone
				    they read heavier than the plain check beside them.
				    `warning` and `info` use the same bare exclamation
				    mark, told apart only by the ring colour, same as
				    `success`'s check is told apart by its own colour —
				    color is the tone signal here, not the glyph's shape.
				    Same default `bold` outline as the rest of the app,
				    one shared size (`h-4 w-4`) for all three. */}
				<span
					aria-hidden="true"
					className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.5px] ${TONE_CIRCLE[tone]}`}
				>
					{tone === "success" ? (
						<CheckIcon className="h-4 w-4" />
					) : (
						<ExclamationMarkIcon className="h-4 w-4" />
					)}
				</span>
				{/* Badges are named for what they're about, now that they
				    sit in the summary rather than by the field (or, for
				    non-food, the row-level control) they flag — a reader
				    scanning collapsed rows shouldn't have to expand one to
				    learn a generic "needs attention" means the subcategory,
				    or that this line isn't food at all. */}
				<ItemSummary
					title={productType || printedName || "New item"}
					priceText={priceText}
					discountText={discountText}
					printedName={printedName}
					categoryPath={categoryPath}
					note={
						missing.length > 0 ? `Needs ${listMissing(missing)}` : undefined
					}
					badges={
						showBadges ? (
							<Badge tone={badgeTone} icon={badgeIcon}>
								Not food
							</Badge>
						) : undefined
					}
				/>
				<span
					aria-hidden="true"
					className="flex h-6 shrink-0 items-center text-base-content/70"
				>
					<CaretDownIcon
						className={`h-4 w-4 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
					/>
				</span>
			</button>
			<div
				id={`item-${index}-fields`}
				hidden={!open}
				className="grid grid-cols-1 gap-x-4 gap-y-3 px-5 pt-3 pb-4 sm:grid-cols-2"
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

					<ProductTypeInput
						index={index}
						value={item.productType}
						// Shown as what the item is saved as without a product type.
						printedName={missing.includes("productType") ? "" : printedName}
						saved={productTypeOptions}
						onChange={(value) => onFieldChange(id, "productType", value)}
						onSettled={goToHomeOf}
					/>

					<label
						className="flex flex-col gap-2"
						htmlFor={`item-${index}-category`}
					>
						<span className="text-sm font-medium text-base-content/70">
							Category
						</span>
						<Select
							id={`item-${index}-category`}
							placeholderShown={!categoryChosen}
							value={categoryChosen ? item.category : ""}
							onChange={(e) => {
								if (isValidCategoryId(e.target.value)) {
									setCategory(e.target.value);
								}
							}}
						>
							{!categoryChosen && (
								<option value="" disabled>
									Choose a category
								</option>
							)}
							{CATEGORY_IDS.map((categoryId) => (
								<option key={categoryId} value={categoryId}>
									{CATEGORY_DISPLAY_NAMES[categoryId]}
								</option>
							))}
						</Select>
					</label>

					<label
						className="flex flex-col gap-2"
						htmlFor={`item-${index}-subcategory`}
					>
						<span className="text-sm font-medium text-base-content/70">
							Subcategory
						</span>
						{/* A closed list, so a select rather than free text. Keyed
						    on the category: a new category may clear the value
						    (`updateItemField`), and the placeholder must show then. */}
						<Select
							id={`item-${index}-subcategory`}
							placeholderShown={subcategory === null}
							value={subcategory ?? ""}
							onChange={(e) => setSubcategory(e.target.value)}
						>
							{subcategory === null && (
								<option value="" disabled>
									Choose a subcategory
								</option>
							)}
							{subcategoryNames.map((name) => (
								<option key={name} value={name}>
									{name}
								</option>
							))}
						</Select>
					</label>

					{elsewhere && (
						<label className="flex w-fit cursor-pointer items-start gap-2 text-sm">
							<input
								id={`item-${index}-elsewhere`}
								type="checkbox"
								className="checkbox checkbox-sm"
								checked={elsewhere.change}
								onChange={(e) => elsewhere.onChange(id, e.target.checked)}
							/>
							<span className="text-pretty">
								Also change it in{" "}
								{describeCount(elsewhere.receiptCount, "other receipt")}
							</span>
						</label>
					)}
				</div>

				<div className="flex flex-col gap-3">
					{/* An odd field out takes the whole line, so the total is
					    never left beside a gap. */}
					<div className="grid grid-cols-2 gap-3">
						{quantityField}
						{sizeField}
						{!manual && unitPriceField}
						<div
							className={
								(sizeField !== null) === manual ? "col-span-full" : undefined
							}
						>
							{totalField}
						</div>
						{discountRow}
					</div>

					{!isFlagged && removeControl}
				</div>

				{/* Non-food's acknowledgment now matches Subcategory's exactly
				    — a plain "I reviewed" checkbox, not a radio pair, since
				    keeping a line is never destructive and there's nothing to
				    confirm. "Remove item" shares this footer row, on the far
				    side, so the two line up at every width. */}
				{isFlagged && (
					<div className="col-span-full flex flex-wrap items-center gap-3">
						<label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
							<input
								id={`item-${index}-nonfood-reviewed`}
								type="checkbox"
								className="checkbox checkbox-info checkbox-sm"
								checked={acknowledged}
								onChange={(e) => setAcknowledged(e.target.checked)}
							/>
							I reviewed
						</label>
						{removeControl}
					</div>
				)}
			</div>
		</li>
	);
}
