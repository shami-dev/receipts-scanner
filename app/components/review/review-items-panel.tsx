import { useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { itemRowId } from "~/components/receipts/search-match";
import { clearOfPinnedPhoto } from "~/components/review/pinned-receipt-photo";
import { productFieldId } from "~/components/review/product-input";
import { ReviewItemRow } from "~/components/review/review-item-row";
import { ReviewTotalsFooter } from "~/components/review/review-totals-footer";
import { Panel } from "~/components/ui/panel";
import type { ReceiptDraftActions } from "~/hooks/use-receipt-draft";
import type { AddedNames } from "~/lib/product-filing";
import { addedProductsOn, movesAddedProduct } from "~/lib/product-search";
import type { ReceiptDraft, ReceiptItemDraft } from "~/lib/receipt-draft";
import { isToCheck } from "~/lib/receipt-draft-validation";
import type {
	DraftReconciliation,
	TotalsStatus,
} from "~/lib/review-reconciliation";

interface ReviewItemsPanelProps {
	draft: ReceiptDraft;
	actions: ReceiptDraftActions;
	/** The products this account has added to the list. */
	addedProducts: AddedNames;
	reconciliation: DraftReconciliation;
	totals: TotalsStatus;
	/** "It's correct" ticked or unticked under the totals. */
	onTotalsReviewed: (reviewed: boolean) => void;
	/** The photo pinned over the fields, if there is one to scroll clear of. */
	previewUrl: string | null;
	/** The saved receipt being edited, as it was. Not on a first review. */
	original?: ReceiptDraft;
	/** On how many other receipts each item could change too, by its id. */
	elsewhere?: ReadonlyMap<number, number>;
	/** The ids of the items a search found. */
	matchedIds?: readonly (number | undefined)[];
}

const isFiledAlike = (a: ReceiptItemDraft, b: ReceiptItemDraft) =>
	a.item.productType === b.item.productType &&
	a.item.category === b.item.category &&
	a.item.subcategory === b.item.subcategory;

/**
 * The Items panel of both editors, a new scan's review and a saved receipt's:
 * every item, the sums, and "Add item". Its header counts the items to look at
 * before saving and goes through them one by one.
 */
export function ReviewItemsPanel({
	draft,
	actions,
	addedProducts,
	reconciliation,
	totals,
	onTotalsReviewed,
	previewUrl,
	original,
	elsewhere,
	matchedIds = [],
}: ReviewItemsPanelProps) {
	const { items, currency } = draft;
	const added = useMemo(
		() => addedProductsOn(draft, addedProducts),
		[draft, addedProducts],
	);
	const toCheck = items.flatMap((entry, index) =>
		isToCheck(entry) ? [index] : [],
	);

	// By id, which removing an item above doesn't shift.
	const lastChecked = useRef<number | null>(null);
	const goToNext = () => {
		const last = items.findIndex((entry) => entry.id === lastChecked.current);
		const next = toCheck.find((index) => index > last) ?? toCheck[0];
		if (next === undefined) return;
		lastChecked.current = items[next].id;
		const row = document.getElementById(itemRowId(next));
		row?.scrollIntoView({ block: "start" });
		row?.querySelector("button")?.focus({ preventScroll: true });
	};

	const addItem = () => {
		// Focused in the same tap: later, a phone wouldn't bring up its keyboard.
		flushSync(actions.addItem);
		document.getElementById(productFieldId(items.length))?.focus();
	};

	return (
		<Panel
			title={`Items · ${items.length}`}
			meta={
				toCheck.length > 0 && (
					<button
						type="button"
						className="focus-ring -my-3 cursor-pointer py-3 font-medium text-base-content text-sm"
						onClick={goToNext}
					>
						<span className="text-link">{toCheck.length} to check</span>
					</button>
				)
			}
			divided
			footer={
				<ReviewTotalsFooter
					linesTotalCents={reconciliation.linesTotalCents}
					discountCents={reconciliation.discountCents}
					depositCents={reconciliation.depositCents}
					totalPaidCents={draft.totalPaidCents}
					excludedCents={draft.excludedCents}
					currency={currency}
					status={totals}
					onReviewedChange={onTotalsReviewed}
					onAddItem={addItem}
				/>
			}
		>
			{items.map((entry, index) => {
				const receiptCount = elsewhere?.get(entry.id);
				const saved = original?.items.find(({ id }) => id === entry.id);
				return (
					<ReviewItemRow
						key={entry.id}
						entry={entry}
						index={index}
						canRemove={items.length > 1}
						added={added}
						// An item saved before its product moved goes along only
						// once it is changed itself.
						movesProduct={
							!(saved && isFiledAlike(saved, entry)) &&
							movesAddedProduct(entry, addedProducts)
						}
						onFieldChange={actions.setItemField}
						onProductPick={actions.setItemProduct}
						onPlaceChange={actions.setItemPlace}
						onQuantityChange={actions.setItemQuantityInput}
						onQuantityBlur={actions.commitItemQuantityInput}
						onPackSizeChange={actions.setItemPackSizeInput}
						onPackSizeBlur={actions.commitItemPackSizeInput}
						onPriceChange={actions.setItemPriceInput}
						onPriceBlur={actions.commitItemPriceInput}
						onRemove={actions.removeItem}
						onRemoveDiscount={actions.removeItemDiscount}
						elsewhere={
							receiptCount === undefined
								? undefined
								: {
										receiptCount,
										change: entry.changeElsewhere ?? false,
										onChange: actions.setItemChangeElsewhere,
									}
						}
						currency={currency}
						isSearchMatch={matchedIds.includes(entry.id)}
						scrollMargin={clearOfPinnedPhoto(previewUrl)}
					/>
				);
			})}
		</Panel>
	);
}
