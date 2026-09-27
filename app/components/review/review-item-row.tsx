import { type ComponentProps, useEffect, useState } from "react";
import {
	CaretDownIcon,
	CheckIcon,
	ExclamationMarkIcon,
	XIcon,
} from "~/components/icons";
import { Badge } from "~/components/ui/badge";
import { Combobox } from "~/components/ui/combobox";
import { formatCurrency } from "~/lib/format";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	type EditableItemField,
	type ManualItemField,
	missingManualFields,
	type PriceField,
	type ReceiptItemDraft,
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

const MISSING_LABEL: Record<ManualItemField, string> = {
	name: "name",
	quantity: "quantity",
	price: "price",
	category: "category",
	subcategory: "subcategory",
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
 * Fields split into two stacks — what it is, and how much — so nothing is ever
 * squeezed to a sliver of a column the way Qty used to be, clipped to a single
 * glyph inside a shared 12-column grid. Reordering is gone too: it was
 * mouse-only, with no keyboard path, and never persisted past this form — the
 * DB has no column to hold item order.
 *
 * The row's status is a three-way tone, not a binary flag: `warning` is a
 * real defect (a blank name, an unparseable number) and is the only thing
 * that forces the row open on load; `info` is the model's own call — non-food,
 * or a subcategory outside the vocabulary — worth knowing but not blocking;
 * `success` is a clean or acknowledged line. Acknowledging writes nothing
 * back on its own (session-only — a reload starts every row unjudged again)
 * and looks the same for both reasons: a plain "I reviewed" checkbox, never
 * a radio, since keeping a line is never destructive and there's nothing to
 * confirm. A proposed subcategory gets a "New subcategory" badge
 * beside the item name in the collapsed summary — not buried inside the
 * field it's about — with its checkbox by the field itself; non-food gets a
 * "Not food" badge in that same spot, with its checkbox full width below
 * both field stacks (a call about the whole line, not one field). Ticking
 * either turns its badge green with a check rather than removing it, so the
 * summary keeps its height and the checkbox stays under the pointer. Removing a
 * line is a separate, always-available "Remove item" link — level with
 * Subcategory, or on a non-food line across from that checkbox — on every
 * line, food or not, with its own yes/no rather than a second option paired
 * with keeping it.
 *
 * A row the user added by hand (`entry.manual`) is typed from the paper, not
 * checked against a reading, so it gets a shorter form — name, quantity, line
 * total, category, subcategory — with every field starting empty. Unit is
 * never stored and unit price is derived from the total, and product type is
 * the model's own label; asking for any of them would be busywork. It stays
 * `warning` until a name, a positive quantity, a price, a category and a
 * subcategory are all filled (`missingManualFields`), and Save refuses it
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
	// own id, derived the same way `lineTaxonomy` derives it at save time —
	// so what's offered here always matches what Save will actually write to.
	const subcategoryDbId = subcategoryIdFor(
		item.category,
		resolved?.name ?? FALLBACK_SUBCATEGORY,
	);
	const productTypeOptions = knownProductTypes[subcategoryDbId] ?? [];

	const manual = entry.manual != null;
	const missing = missingManualFields(entry);

	const invalid =
		missing.length > 0 ||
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

	// Neither a non-food line nor a proposed subcategory is a decision that
	// blocks anything — both are the model's own call, shown for information.
	// Only an actually invalid field forces the row open on load (and again
	// whenever the row turns invalid), but it can still be closed — the
	// summary keeps the warning ring, and Save names the row if it blocks.
	const [open, setOpen] = useState(invalid);
	useEffect(() => {
		if (invalid) setOpen(true);
	}, [invalid]);
	const expanded = !collapsible || open;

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
	const needsAttention = (isFlagged || isProposed) && !acknowledged;
	// The Subcategory field's own badge and checkbox are scoped to a
	// genuinely field-level problem — a name outside the vocabulary.
	// Non-food doesn't belong there: the field isn't wrong, the whole line is
	// what's in question, so its own badge and checkbox live at the row
	// level instead (col-span-full, below the two field stacks).
	const subcategoryNeedsAttention = isProposed && !acknowledged;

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
	// a proposed subcategory highlights just its own field, and non-food
	// highlights its own full-width strip below both stacks — never the
	// whole row, now that either is a settle-or-remove nudge rather than a
	// receipt-wide problem.
	const TONE_ROW_TINT = {
		success: "",
		info: "",
		warning: "bg-warning/5",
	} as const;

	const priceText = VALID_PRICE.test(entry.totalInput.trim())
		? formatCurrency(Math.round(Number(entry.totalInput) * 100), currency)
		: "—";
	const productType = item.productType.trim();
	const printedName = item.rawName.trim();
	const categoryPath = [
		categoryChosen ? CATEGORY_DISPLAY_NAMES[item.category] : "",
		item.subcategory.trim(),
	]
		.filter(Boolean)
		.join(" → ");
	// The printed name gets its own line only when the title is the product
	// type — otherwise the title already is the printed name.
	const printedNameLine = productType && printedName !== productType;
	// The badges outlive the acknowledgement: ticking "I reviewed" turns them
	// green with a check rather than removing them. Removing them shrank the
	// summary above the open fields, so the checkbox just clicked jumped up out
	// from under the pointer — and the row lost the record of what was looked at.
	const showBadges = isProposed || isFlagged;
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
	const unitField = (
		<label className="flex flex-col gap-2" htmlFor={`item-${index}-unit`}>
			<span className="text-sm font-medium text-base-content/70">Unit</span>
			<Select
				id={`item-${index}-unit`}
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
			</Select>
		</label>
	);
	const unitPriceField = (
		<label className="flex flex-col gap-2">
			<span className="text-sm font-medium text-base-content/70">
				Unit price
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
	const totalField = (
		<label className="flex flex-col gap-2">
			<span className="text-sm font-medium text-base-content/70">
				Item total
			</span>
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
			/>
		</label>
	);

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
		<li className={`${TONE_ROW_TINT[tone]} ${collapsible ? "" : "px-5 py-4"}`}>
			{collapsible && (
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
					{/* One idea per line — name and price, the printed name,
					    Category → Subcategory, then the badges — rather than
					    "·"-joined fragments that wrap mid-phrase on a phone. */}
					<span className="flex min-w-0 flex-1 flex-col gap-1">
						{/* `leading-6` matches the 24px tone ring beside it, and
						    `items-start` keeps the price on the name's first line
						    when a long name wraps. */}
						<span className="flex items-start justify-between gap-3 text-sm leading-6">
							<span className="min-w-0 break-words font-medium">
								{productType || printedName || "New item"}
							</span>
							<span className="shrink-0 font-mono font-medium">
								{priceText}
							</span>
						</span>
						{printedNameLine && (
							<span className="break-words text-xs text-base-content/70">
								{printedName}
							</span>
						)}
						{categoryPath && (
							<span className="break-words text-xs text-base-content/70">
								{categoryPath}
							</span>
						)}
						{missing.length > 0 && (
							<span className="break-words text-xs text-base-content/70">
								Needs {listMissing(missing)}
							</span>
						)}
						{/* Named for what it's about, now that it sits in the
						    summary rather than by the field (or, for non-food, the
						    row-level control) it flags — a reader scanning
						    collapsed rows shouldn't have to expand one to learn a
						    generic "needs attention" means the subcategory, or
						    that this line isn't food at all. */}
						{showBadges && (
							<span className="flex flex-wrap items-center gap-2">
								{isProposed && (
									<Badge tone={badgeTone} icon={badgeIcon}>
										New subcategory
									</Badge>
								)}
								{isFlagged && (
									<Badge tone={badgeTone} icon={badgeIcon}>
										Not food
									</Badge>
								)}
							</span>
						)}
					</span>
					<span
						aria-hidden="true"
						className="flex h-6 shrink-0 items-center text-base-content/70"
					>
						<CaretDownIcon
							className={`h-4 w-4 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
						/>
					</span>
				</button>
			)}
			<div
				id={`item-${index}-fields`}
				hidden={!expanded}
				className={`grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 ${collapsible ? "px-5 pt-3 pb-4" : ""}`}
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

					{!manual && (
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
					)}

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
									onFieldChange(id, "category", e.target.value);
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

					{/* A `<div>`, not a `<label>` — the checkbox below needs its own
					    `<label>`, and nesting one label inside another is invalid
					    HTML. The field name keeps its input association through
					    its own `htmlFor` instead. No background wash here — the
					    input's own `tone` ring and the checkbox's own colour
					    already carry the "needs a look" signal, without boxing
					    the field off from its neighbours. */}
					<div className="flex flex-col gap-2">
						{/* The badge now sits by the item name in the collapsed
						    summary (above) — a reader shouldn't have to expand the
						    row to learn there's something to look at. This label
						    stays a plain field name. */}
						<label
							htmlFor={`item-${index}-subcategory`}
							className="text-sm font-medium text-base-content/70"
						>
							Subcategory
						</label>
						<Combobox
							id={`item-${index}-subcategory`}
							value={item.subcategory}
							options={options.map((option) => option.name)}
							onChange={(value) => onFieldChange(id, "subcategory", value)}
							placeholder="Type or pick a subcategory"
							tone={subcategoryNeedsAttention ? "info" : undefined}
						/>
						{/* A real toggle, not a link that swaps to a second link —
						    checking it settles the row (green), unchecking brings
						    the review state back. Writes nothing either way: the
						    subcategory text is already what Save will store.
						    `checkbox-info` carries the same tone the badge and the
						    input ring do, so it still reads as part of the same
						    signal now that there's no box around all three. */}
						{isProposed && (
							<label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
								<input
									id={`item-${index}-subcategory-reviewed`}
									type="checkbox"
									className="checkbox checkbox-info checkbox-sm"
									checked={acknowledged}
									onChange={(e) => setAcknowledged(e.target.checked)}
								/>
								I reviewed
							</label>
						)}
					</div>
				</div>

				<div className="flex flex-col gap-3">
					<div className="grid grid-cols-2 gap-3">
						{quantityField}
						{manual ? totalField : unitField}
					</div>
					{!manual && unitPriceField}
					{!manual && totalField}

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
