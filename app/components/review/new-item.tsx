import { FoodPicture } from "~/components/food-picture";
import { PlusLine } from "~/components/line-icons";
import { ItemFields, QUIET_BUTTON } from "~/components/review/slip-item";
import type { ReceiptDraftActions } from "~/hooks/use-receipt-draft";
import { vars } from "~/lib/css-vars";
import { itemLook } from "~/lib/item-look";
import { itemRow } from "~/lib/item-row";
import type { ProductChoice } from "~/lib/product-search";
import type { ReceiptItemDraft } from "~/lib/receipt-draft";

/**
 * An item being added, where the "Add an item" button was. Nothing is amber or
 * red while it is filled in: it only says what it needs once it was asked to go
 * on the receipt without it.
 */
export function NewItem({
	entry,
	index,
	added,
	movesProduct,
	currency,
	actions,
	isAsked,
	onAdd,
	onCancel,
}: {
	entry: ReceiptItemDraft;
	/** Its place in the list, for the ids of its fields. */
	index: number;
	added: readonly ProductChoice[];
	movesProduct: boolean;
	currency: string;
	actions: ReceiptDraftActions;
	/** It was to be added or saved already, so what it needs is said. */
	isAsked: boolean;
	onAdd: () => void;
	onCancel: () => void;
}) {
	const { name, price, path, needs } = itemRow(entry);
	const { picture, color } = itemLook(entry.item);
	const hasProduct = path !== "";
	const isShort = isAsked && needs !== null;
	return (
		<li
			className="slip-row"
			data-line={entry.id}
			data-open
			data-tone={isShort ? "stop" : undefined}
		>
			<div data-face className="row-face">
				<span
					className="row-tile"
					style={vars({ "--hue": hasProduct ? color : "var(--role-rule)" })}
				>
					{hasProduct ? (
						<FoodPicture name={picture} className="size-7" />
					) : (
						<PlusLine className="size-5" />
					)}
				</span>
				<h2 className="row-span-2 self-center font-medium text-base leading-5">
					{name}
				</h2>
				{entry.totalInput.trim() !== "" && (
					<span className="printed row-span-2 self-center text-right text-base leading-5">
						{price}
					</span>
				)}
			</div>
			<ItemFields
				id={`item-${index}-fields`}
				entry={entry}
				index={index}
				added={added}
				movesProduct={movesProduct}
				currency={currency}
				color={color}
				path={path}
				actions={actions}
				onEnter={onAdd}
				foot={
					<>
						<p
							role="alert"
							className={
								isShort ? "col-span-full px-2 py-1 font-semibold" : "sr-only"
							}
						>
							{isShort && needs}
						</p>
						<button
							type="button"
							className={`${QUIET_BUTTON} text-ink cursor-pointer`}
							onClick={onCancel}
						>
							Cancel
						</button>
						<button
							type="button"
							className="slip-done cursor-pointer"
							onClick={onAdd}
						>
							Add item
						</button>
					</>
				}
			/>
		</li>
	);
}
