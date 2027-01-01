import { type KeyboardEvent, type ReactNode, useState } from "react";
import { FoodPicture } from "~/components/food-picture";
import { DownLine, MinusLine, PlusLine } from "~/components/line-icons";
import { CategorySelect } from "~/components/review/category-select";
import {
	Cell,
	CellNote,
	enterCloses,
	NOTE_BUTTON,
	TextCell,
} from "~/components/review/cell";
import { ProductInput } from "~/components/review/product-input";
import { SizeInput } from "~/components/review/size-input";
import { Pick } from "~/components/review/slip-note";
import type { ReceiptDraftActions } from "~/hooks/use-receipt-draft";
import { vars } from "~/lib/css-vars";
import { describeCount } from "~/lib/format";
import { itemLook } from "~/lib/item-look";
import { itemRow, toDecimalText } from "~/lib/item-row";
import { lineDiscountCents, lineDiscountHint } from "~/lib/line-discount";
import {
	isLastPackSize,
	isPackSizeReadable,
	packSizeInput,
	pricePerMeasureText,
	showsSize,
} from "~/lib/pack-size";
import { productOf } from "~/lib/product-filing";
import {
	isAddedName,
	type ProductChoice,
	questionChoices,
} from "~/lib/product-search";
import { isPricedPerMeasure, type ReceiptItemDraft } from "~/lib/receipt-draft";
import { isToCheck } from "~/lib/receipt-draft-validation";
import { isMeasuredUnit } from "~/lib/reconciliation";
import { isUnanswered } from "~/lib/scan-pick";
import { sizeSuggestions, unlikelySize } from "~/lib/size-help";

interface SlipItemProps {
	entry: ReceiptItemDraft;
	/** Its place in the list, for the ids of its fields. */
	index: number;
	/** The products that aren't on the list but can be picked (`addedProductsOn`). */
	added: readonly ProductChoice[];
	/** Whether saving files its product somewhere else on every receipt. */
	movesProduct: boolean;
	currency: string;
	actions: ReceiptDraftActions;
	/** The receipt must keep at least one item. */
	canRemove: boolean;
	/** On how many other saved receipts its change could be made as well. */
	elsewhere?: number;
	/** What keeps the receipt from being saved, if it is this item. */
	problem: string | null;
	isOpen: boolean;
	onToggle: () => void;
	/** Opens it at the Product field, for a product that isn't offered. */
	onSomethingElse: () => void;
	onRemove: () => void;
}

/**
 * One item, on one line that opens in place: what it is over what the receipt
 * calls it, and the price over what makes it up.
 *
 * Amber is something to have a look at. What the scan wasn't sure of is asked
 * and answered in the row itself, without opening it. Red comes only after Save
 * was turned away because of this item.
 */
export function SlipItem({
	entry,
	index,
	added,
	movesProduct,
	currency,
	actions,
	canRemove,
	elsewhere,
	problem,
	isOpen,
	onToggle,
	onSomethingElse,
	onRemove,
}: SlipItemProps) {
	const { id, item } = entry;
	const { name, printedName, place, path, price, detail, needs, isFood } =
		itemRow(entry);
	const { picture, color } = itemLook(item);
	const fieldsId = `item-${index}-fields`;

	const done = () => {
		// Closed with the scan's guess in the field, which is an answer to it.
		const product = productOf(item);
		if (product !== null && isUnanswered(item.scanPick)) {
			const { category, subcategory } = item;
			actions.setItemProduct(id, { name: product, category, subcategory });
		}
		onToggle();
	};

	return (
		<li
			className="slip-row"
			data-line={id}
			data-open={isOpen || undefined}
			data-tone={problem ? "stop" : isToCheck(entry) ? "look" : undefined}
		>
			<button
				type="button"
				data-face
				data-item
				aria-expanded={isOpen}
				aria-controls={fieldsId}
				onClick={isOpen ? done : onToggle}
				className="row-face focus-ring-inset cursor-pointer"
			>
				<span className="row-tile" style={vars({ "--hue": color })}>
					<FoodPicture name={picture} className="size-7" />
				</span>
				<span className="font-medium text-base leading-5">{name}</span>
				{/* Opened, its fields say it in full. */}
				{place && !isOpen && <span className="row-place">{place}</span>}
				<span className="row-price printed text-right text-base leading-5">
					{price}
				</span>
				<span className="row-under">
					<span>
						{printedName}
						{!isFood && (
							<span className="slip-tag">
								{printedName && <span className="sr-only">, </span>}
								Not food
							</span>
						)}
					</span>
					{detail && <span>{detail}</span>}
				</span>
				<DownLine className="row-arrow" />
			</button>
			{problem && (isOpen || needs === null) && (
				<p className="px-2 pb-2 text-pretty font-semibold">
					{needs ?? problem}
				</p>
			)}
			{!isOpen && isToCheck(entry) && (
				<ItemAsks
					entry={entry}
					index={index}
					added={added}
					needs={needs}
					onPick={(product) => actions.setItemProduct(id, product)}
					onSomethingElse={onSomethingElse}
				/>
			)}
			{movesProduct && !isOpen && (
				<p className="px-2 pb-2 text-pretty text-sm">
					{`This moves ${name} on all your receipts`}
				</p>
			)}
			{elsewhere !== undefined && !isOpen && (
				<ChangeElsewhere entry={entry} count={elsewhere} actions={actions} />
			)}
			{isOpen && (
				<ItemFields
					id={fieldsId}
					entry={entry}
					index={index}
					added={added}
					movesProduct={movesProduct}
					currency={currency}
					color={color}
					path={path}
					actions={actions}
					elsewhere={elsewhere}
					onEnter={done}
					foot={
						<RemoveOrDone
							canRemove={canRemove}
							onRemove={onRemove}
							onDone={done}
						/>
					}
				/>
			)}
		</li>
	);
}

/** The same item was read the same way on other receipts too. */
function ChangeElsewhere({
	entry: { id, changeElsewhere },
	count,
	actions,
}: {
	entry: ReceiptItemDraft;
	count: number;
	actions: ReceiptDraftActions;
}) {
	return (
		<label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 px-2 pb-1 text-[0.9375rem] text-ink leading-5">
			<input
				type="checkbox"
				className="checkbox checkbox-sm border-ink"
				checked={changeElsewhere === true}
				onChange={(event) =>
					actions.setItemChangeElsewhere(id, event.currentTarget.checked)
				}
			/>
			{`Also change it in ${describeCount(count, "other receipt")}`}
		</label>
	);
}

/** "Which one is it?", with what the scan was choosing between. */
function ItemAsks({
	entry,
	index,
	added,
	needs,
	onPick,
	onSomethingElse,
}: {
	entry: ReceiptItemDraft;
	index: number;
	added: readonly ProductChoice[];
	needs: string | null;
	onPick: (product: ProductChoice) => void;
	onSomethingElse: () => void;
}) {
	const choices = questionChoices(entry, added);
	const labelId = `item-${index}-asks`;
	if (choices.length === 0) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2">
				<p>{needs ?? "Which one is it?"}</p>
				<Pick onPick={onSomethingElse}>Fill it in</Pick>
			</div>
		);
	}
	return (
		<fieldset
			aria-labelledby={labelId}
			className="flex min-w-0 flex-wrap items-center justify-between gap-y-1 px-2 pb-3 text-[0.9375rem] leading-5"
		>
			<span id={labelId}>Which one is it?</span>
			<button
				type="button"
				className={`${NOTE_BUTTON} cursor-pointer`}
				onClick={onSomethingElse}
			>
				Something else
			</button>
			<div className="flex w-full flex-wrap gap-2">
				{choices.map(({ product, isNew }) => (
					<Pick key={product.name} onPick={() => onPick(product)}>
						{isNew ? `Add “${product.name}”` : product.name}
					</Pick>
				))}
			</div>
		</fieldset>
	);
}

export const QUIET_BUTTON =
	"press-ink h-12 rounded-key px-3 text-left font-medium text-base";

/**
 * What an item is, and how much. Its category follows from the product, and is
 * a field only for a product of the user's own, as nothing else says where that
 * goes.
 *
 * How much takes two fields for any food: Quantity is how many, Size how much
 * in each. Two 300 ml bottles are 2 and 300 ml, and bananas off the scales are
 * 1 and 0.514 kg. There is no unit to choose: the size says it.
 *
 * An item added by hand is typed from the paper and has nothing printed to
 * compare with, so it goes without the printed name and the unit price.
 */
export function ItemFields({
	id: fieldsId,
	entry,
	index,
	added,
	movesProduct,
	currency,
	color,
	path,
	actions,
	elsewhere,
	onEnter,
	foot,
}: {
	id: string;
	entry: ReceiptItemDraft;
	index: number;
	added: readonly ProductChoice[];
	movesProduct: boolean;
	currency: string;
	color: string;
	/** Where its product is filed, category and all. */
	path: string;
	actions: ReceiptDraftActions;
	elsewhere?: number;
	/** Enter in one of the fields, which does what the button at the foot does. */
	onEnter: () => void;
	/** The buttons under the fields. */
	foot: ReactNode;
}) {
	const { id, item } = entry;
	const isManual = entry.manual === true;
	const product = productOf(item);
	const field = (name: string) => `item-${index}-${name}`;
	const sign = currency === "EUR" ? "€" : currency;
	const hasSize = showsSize(item);
	const discountHint = lineDiscountHint(
		item.totalPriceCents,
		lineDiscountCents(item),
		currency,
	);

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Enter in one of its fields closes it, like the button at its foot
		<div
			id={fieldsId}
			className="cells"
			onKeyDown={(event: KeyboardEvent) => enterCloses(event, onEnter)}
		>
			<ProductInput
				entry={entry}
				index={index}
				product={product}
				added={added}
				onPick={(choice) => actions.setItemProduct(id, choice)}
			/>
			{product !== null && isAddedName(product) ? (
				<>
					<Cell label="Category" htmlFor={field("category")} isWide>
						<CategorySelect
							id={field("category")}
							place={item}
							onChange={(next) => actions.setItemPlace(id, next)}
							describedBy={movesProduct ? field("category-note") : undefined}
						/>
						<DownLine className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 opacity-60" />
					</Cell>
					{movesProduct && (
						<CellNote id={field("category-note")}>
							{`This moves ${product} on all your receipts`}
						</CellNote>
					)}
				</>
			) : (
				path && (
					<p className="col-span-full flex items-center gap-2 px-3 pb-1 text-[0.9375rem] leading-5">
						<span
							className="size-3 shrink-0 rounded-sm"
							style={{ background: color }}
						/>
						{path}
					</p>
				)
			)}
			{elsewhere !== undefined && (
				<div className="col-span-full">
					<ChangeElsewhere entry={entry} count={elsewhere} actions={actions} />
				</div>
			)}

			<Quantity
				id={field("quantity")}
				value={entry.quantityInput}
				isWide={!hasSize && !isManual}
				onType={(text) => actions.setItemQuantityInput(id, text)}
				onDone={() => actions.commitItemQuantityInput(id)}
			/>
			{hasSize && (
				<Size
					id={field("size")}
					entry={entry}
					currency={currency}
					onType={(text) => actions.setItemPackSizeInput(id, text)}
					onDone={() => actions.commitItemPackSizeInput(id)}
				/>
			)}
			{!isManual && (
				<TextCell
					id={field("unit-price")}
					label={
						isPricedPerMeasure(item)
							? `Price per ${item.unit}, ${sign}`
							: `Unit price, ${sign}`
					}
					isFigures
					inputMode="decimal"
					placeholder="–"
					value={entry.unitInput}
					onChange={(text) =>
						actions.setItemPriceInput(id, "unit", toDecimalText(text))
					}
					onBlur={() => actions.commitItemPriceInput(id, "unit")}
				/>
			)}
			<TextCell
				id={field("total")}
				label={`Total, ${sign}`}
				isFigures
				isWide={isManual && hasSize}
				inputMode="decimal"
				placeholder="0.00"
				value={entry.totalInput}
				aria-describedby={discountHint ? field("discount-note") : undefined}
				onChange={(text) =>
					actions.setItemPriceInput(id, "total", toDecimalText(text))
				}
				onBlur={() => actions.commitItemPriceInput(id, "total")}
			/>
			{/* For a saving read as taken off at the till when the receipt only
			 * reported it: no other field can clear a discount. */}
			{discountHint && (
				<CellNote>
					<span id={field("discount-note")}>{discountHint}</span>
					<button
						type="button"
						className={`${NOTE_BUTTON} cursor-pointer`}
						onClick={() => actions.removeItemDiscount(id)}
					>
						Remove discount
					</button>
				</CellNote>
			)}
			{!isManual && (
				<TextCell
					id={field("printed")}
					label="Printed as"
					isWide
					isFigures
					value={item.rawName}
					onChange={(text) => actions.setItemField(id, "rawName", text)}
				/>
			)}
			{foot}
		</div>
	);
}

/** What ends the work on an item that is on the receipt already. */
function RemoveOrDone({
	canRemove,
	onRemove,
	onDone,
}: Pick<SlipItemProps, "canRemove" | "onRemove"> & { onDone: () => void }) {
	const [isRemoving, setIsRemoving] = useState(false);
	// The second Remove is on the other side, out of a double tap's way.
	return isRemoving ? (
		<>
			<button
				type="button"
				className={`${QUIET_BUTTON} text-ink cursor-pointer`}
				onClick={() => setIsRemoving(false)}
			>
				Keep it
			</button>
			<button
				type="button"
				className="slip-done bg-danger text-white cursor-pointer"
				onClick={onRemove}
			>
				Remove item
			</button>
		</>
	) : (
		<>
			<button
				type="button"
				disabled={!canRemove}
				className={`${QUIET_BUTTON} text-danger-ink disabled:cursor-not-allowed disabled:opacity-50`}
				onClick={() => setIsRemoving(true)}
			>
				Remove
			</button>
			<button
				type="button"
				className="slip-done cursor-pointer"
				onClick={onDone}
			>
				Done
			</button>
		</>
	);
}

function Quantity({
	id,
	value,
	isWide,
	onType,
	onDone,
}: {
	id: string;
	value: string;
	isWide: boolean;
	onType: (text: string) => void;
	onDone: () => void;
}) {
	const count = Number(value) || 0;
	const step = (by: number) => {
		onType(String(Math.max(1, Math.round(count) + by)));
		onDone();
	};
	return (
		<div
			className={`cell cell-stepper ${isWide ? "col-span-full" : ""}`}
			data-figures
		>
			<label htmlFor={id}>Quantity</label>
			<input
				id={id}
				type="text"
				inputMode="decimal"
				autoComplete="off"
				placeholder="1"
				className="cell-input"
				value={value}
				onChange={(event) => onType(toDecimalText(event.target.value))}
				onBlur={onDone}
			/>
			<button
				type="button"
				aria-label="One less"
				disabled={count <= 1}
				className="focus-ring-inset left-px cursor-pointer disabled:cursor-default disabled:opacity-40"
				onClick={() => step(-1)}
			>
				<MinusLine className="size-5" />
			</button>
			<button
				type="button"
				aria-label="One more"
				className="focus-ring-inset right-px cursor-pointer"
				onClick={() => step(1)}
			>
				<PlusLine className="size-5" />
			</button>
		</div>
	);
}

/**
 * How much one of them holds. It starts out as the weight on the receipt, the
 * size typed last time or the one in the name, until something is typed here.
 */
function Size({
	id,
	entry: { item, manual },
	currency,
	onType,
	onDone,
}: {
	id: string;
	entry: ReceiptItemDraft;
	currency: string;
	onType: (text: string) => void;
	onDone: () => void;
}) {
	// It holds a number and a unit, so it doesn't read until it is nearly
	// finished: only judged once left.
	const [isTyping, setIsTyping] = useState(false);
	const isUnreadable = !isTyping && !isPackSizeReadable(item);
	const unlikely = isUnreadable ? null : unlikelySize(item, currency);
	const value = packSizeInput(item);
	const note = isUnreadable
		? "Use a weight, volume or count, like 500 g or 12 pieces"
		: (unlikely?.message ??
			[
				// Sold by weight, the price beside it says so already.
				!isMeasuredUnit(item.unit) || manual
					? pricePerMeasureText(item, currency)
					: undefined,
				isLastPackSize(item) ? "Same size as last time" : undefined,
			]
				.filter(Boolean)
				.join(", "));
	return (
		<>
			<Cell label="Size" htmlFor={id} isFigures>
				<SizeInput
					id={id}
					placeholder="None"
					value={value}
					suggestions={sizeSuggestions(value, item)}
					onChange={onType}
					onFocus={() => setIsTyping(true)}
					onBlur={() => {
						setIsTyping(false);
						onDone();
					}}
					invalid={isUnreadable}
					describedBy={note ? `${id}-note` : undefined}
				/>
			</Cell>
			{note && (
				<CellNote>
					<span
						id={`${id}-note`}
						className={
							isUnreadable || unlikely ? "font-medium text-ink" : undefined
						}
					>
						{note}
					</span>
					{unlikely && (
						<button
							type="button"
							className={`${NOTE_BUTTON} cursor-pointer`}
							onClick={() => {
								onType(unlikely.suggestion);
								onDone();
							}}
						>
							{`Use ${unlikely.suggestion}`}
						</button>
					)}
				</CellNote>
			)}
		</>
	);
}
