import { useMemo, useState } from "react";
import { useNavigation, useSubmit } from "react-router";
import { useScrollToSearchMatch } from "~/components/receipts/search-match";
import { DatePlausibilityCue } from "~/components/review/date-plausibility-cue";
import { NonFoodReceiptRollup } from "~/components/review/non-food-cue";
import {
	belowPinnedPhoto,
	clearOfPinnedPhoto,
	PinnedReceiptPhoto,
} from "~/components/review/pinned-receipt-photo";
import { ReviewDetailsPanel } from "~/components/review/review-details-panel";
import { ReviewItemRow } from "~/components/review/review-item-row";
import { ReviewSaveBar } from "~/components/review/review-save-bar";
import { ReviewTotalsFooter } from "~/components/review/review-totals-footer";
import { UnsavedChangesDialog } from "~/components/review/unsaved-changes-dialog";
import { Panel } from "~/components/ui/panel";
import { Toast } from "~/components/ui/toast";
import { useKeptDraft } from "~/hooks/use-kept-draft";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { useUnsavedChangesGuard } from "~/hooks/use-unsaved-changes-guard";
import { describeCount } from "~/lib/format";
import { savedDraftId } from "~/lib/kept-draft";
import type { ExtractedReceipt } from "~/lib/openai.server";
import type { AddedNames } from "~/lib/product-filing";
import { createReceiptDraft, toExtractedReceipt } from "~/lib/receipt-draft";
import { validateDraft } from "~/lib/receipt-draft-validation";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	summaryDateStatus,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import { reconcileDraft, totalsStatus } from "~/lib/review-reconciliation";
import { changesElsewhere, type SameItems } from "~/lib/same-item";
import { describeDraftChanges } from "~/lib/saved-receipt-draft";

interface ReceiptEditFormProps {
	extracted: ExtractedReceipt;
	previewUrl: string | null;
	filename: string | null;
	/** The items a search on `/receipts` found, by position as saved. */
	matchedItems: number[];
	/** The products this account has added to the list. */
	addedProducts: AddedNames;
	/** The items the user's other receipts have too. */
	sameItems: SameItems;
	receiptId: string;
	/** Where Cancel goes: the receipt's read-only view. */
	viewHref: string;
	serverError: string | null;
}

/**
 * `/receipts/:id?edit` (sketch 2b): the `/to-review/receipt` layout and components
 * as-is, over a draft seeded from the saved rows. What differs is the ending —
 * the save bar restates exactly what will change instead of a generic "Ready
 * to save", and Cancel just drops the draft (no confirm; nothing is lost that
 * was ever saved).
 *
 * Only the cues that re-check the *numbers* come along. The duplicate and
 * non-purchase cues are judgements about whether a scan should be saved at all,
 * which this receipt already answered.
 */
export function ReceiptEditForm({
	extracted,
	previewUrl,
	filename,
	matchedItems,
	addedProducts,
	sameItems,
	receiptId,
	viewHref,
	serverError,
}: ReceiptEditFormProps) {
	useScrollToSearchMatch();
	const { draft, actions } = useReceiptDraft(extracted);
	// Same seed `useReceiptDraft` built from, so line ids line up for the diff.
	const original = useMemo(() => createReceiptDraft(extracted), [extracted]);
	// By id, which removing or adding an item doesn't shift.
	const matchedIds = matchedItems.map((index) => original.items[index]?.id);

	const elsewhere = useMemo(
		() => changesElsewhere(original, draft, sameItems, addedProducts),
		[original, draft, sameItems, addedProducts],
	);
	// The notes are there ticked or not, as the checkbox may be folded away or
	// off the screen.
	const changes = useMemo(
		() => describeDraftChanges(original, draft, elsewhere.notes),
		[original, draft, elsewhere],
	);

	const [clientError, setClientError] = useState<string | null>(null);
	const [serverErrorDismissed, setServerErrorDismissed] = useState(false);
	const navigation = useNavigation();
	const submit = useSubmit();
	const isSaving = navigation.state !== "idle" && navigation.formMethod != null;
	const isDirty = changes.length > 0;
	const unsavedChangesGuard = useUnsavedChangesGuard(isDirty);
	const basis = useMemo(() => JSON.stringify(extracted), [extracted]);
	const dropKeptEdits = useKeptDraft({
		id: savedDraftId(receiptId),
		basis,
		draft,
		isDirty,
		onRestore: actions.replaceDraft,
	});
	const errorMessage =
		clientError ??
		(!isSaving && serverError != null && !serverErrorDismissed
			? serverError
			: null);

	const reconciliation = useMemo(() => reconcileDraft(draft), [draft]);
	const totalEntered = draft.totalPaidInput.trim() !== "";
	// Keyed on the gap plus the current item ids (never reused), not the gap
	// value alone — dismissing at a gap of €X, then removing and re-adding a
	// line that brings the gap back to the same €X, must re-arm the cue rather
	// than come back already dismissed.
	const gapKey = `${reconciliation.gapCents}:${draft.items.map((entry) => entry.id).join(",")}`;
	const [dismissedGapKey, setDismissedGapKey] = useState<string | null>(null);
	const totals = totalsStatus(reconciliation, {
		totalEntered,
		dismissed: gapKey === dismissedGapKey,
	});

	const datePlausibility = useMemo(
		() => checkTransactionDatePlausibility(draft.transactionDate),
		[draft.transactionDate],
	);
	const yearCheck = useMemo(
		() => checkTransactionYear(draft.transactionDate),
		[draft.transactionDate],
	);
	const [dismissedImplausibleDate, setDismissedImplausibleDate] = useState<
		string | null
	>(null);
	const showDateCue =
		!datePlausibility.plausible &&
		(!yearCheck.inRange || draft.transactionDate !== dismissedImplausibleDate);

	const flaggedItemCount = draft.items.filter(
		(entry) => entry.item.pantryRelevant === false,
	).length;

	function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
		e.preventDefault();
		const problem =
			validateDraft(draft) ??
			(yearCheck.inRange ? null : transactionYearMessage(yearCheck));
		setClientError(problem);
		if (problem) return;

		setServerErrorDismissed(false);
		const fd = new FormData();
		fd.set("intent", "update");
		fd.set("payload", JSON.stringify(toExtractedReceipt(draft)));
		fd.set("changeElsewhere", JSON.stringify(elsewhere.positions));
		submit(fd, { method: "post" });
	}

	const changeCount = changes.length;
	const headline = isSaving
		? "Saving…"
		: changeCount === 0
			? "No changes yet"
			: describeCount(changeCount, "change");

	return (
		<>
			<form onSubmit={handleSubmit} className="mt-2 flex flex-col gap-6">
				<Panel tone="warning">
					<p className="px-5 py-3 text-sm">
						Editing a saved receipt: your changes update the dashboard when you
						save.
					</p>
				</Panel>

				{errorMessage && (
					<Toast
						tone="error"
						onDismiss={() => {
							setClientError(null);
							setServerErrorDismissed(true);
						}}
					>
						{errorMessage}
					</Toast>
				)}

				<NonFoodReceiptRollup
					flaggedCount={flaggedItemCount}
					itemCount={draft.items.length}
				/>

				<div className="grid items-start gap-7 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
					<PinnedReceiptPhoto
						previewUrl={previewUrl}
						filename={filename ?? "receipt"}
					/>

					<div
						className={`flex min-w-0 flex-col gap-6 ${belowPinnedPhoto(previewUrl)}`}
					>
						<ReviewDetailsPanel
							store={draft.store}
							transactionDate={draft.transactionDate}
							currency={draft.currency}
							totalPaidInput={draft.totalPaidInput}
							depositInput={draft.depositInput}
							basketDiscountInput={draft.basketDiscountInput}
							dateStatus={summaryDateStatus(showDateCue, yearCheck)}
							totalsStatus={totals}
							totalPaidWarning={totals.kind === "gap"}
							dateCue={
								showDateCue ? (
									<DatePlausibilityCue
										transactionDate={draft.transactionDate}
										yearCheck={yearCheck}
										suggestion={datePlausibility.suggestion}
										onUseSuggestion={actions.setTransactionDate}
										onLeaveAsIs={() =>
											setDismissedImplausibleDate(draft.transactionDate)
										}
									/>
								) : undefined
							}
							onStoreChange={actions.setStoreField}
							onTransactionDateChange={actions.setTransactionDate}
							onTotalPaidChange={actions.setTotalPaidInput}
							onTotalPaidBlur={actions.commitTotalPaidInput}
							onDepositChange={actions.setDepositInput}
							onDepositBlur={actions.commitDepositInput}
							onBasketDiscountChange={actions.setBasketDiscountInput}
							onBasketDiscountBlur={actions.commitBasketDiscountInput}
						/>

						<Panel
							title={`Items · ${draft.items.length}`}
							divided
							footer={
								<ReviewTotalsFooter
									linesTotalCents={reconciliation.linesTotalCents}
									discountCents={reconciliation.discountCents}
									depositCents={reconciliation.depositCents}
									totalPaidCents={draft.totalPaidCents}
									excludedCents={draft.excludedCents}
									currency={draft.currency}
									status={totals}
									onReviewedChange={(reviewed) =>
										setDismissedGapKey(reviewed ? gapKey : null)
									}
									onAddItem={actions.addItem}
								/>
							}
						>
							{draft.items.map((entry, index) => {
								const receiptCount = elsewhere.offers.get(entry.id);
								return (
									<ReviewItemRow
										key={entry.id}
										entry={entry}
										index={index}
										canRemove={draft.items.length > 1}
										addedProducts={addedProducts}
										onFieldChange={actions.setItemField}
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
										currency={draft.currency}
										searchMatch={
											matchedIds.includes(entry.id)
												? clearOfPinnedPhoto(previewUrl)
												: undefined
										}
									/>
								);
							})}
						</Panel>

						<ReviewSaveBar
							headline={headline}
							detail={
								isSaving
									? "Writing your changes."
									: changeCount === 0
										? "Change any field above, then save."
										: changes.join(" · ")
							}
							saveLabel="Save changes"
							discardLabel="Cancel"
							saveDisabled={changeCount === 0}
							isSaving={isSaving}
							discardHref={viewHref}
						/>
					</div>
				</div>
			</form>

			<UnsavedChangesDialog
				{...unsavedChangesGuard}
				onLeave={() => {
					dropKeptEdits();
					unsavedChangesGuard.onLeave();
				}}
			/>
		</>
	);
}
