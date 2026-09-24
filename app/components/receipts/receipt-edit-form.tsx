import { useMemo, useState } from "react";
import { useNavigate, useNavigation, useSubmit } from "react-router";
import { DatePlausibilityCue } from "~/components/review/date-plausibility-cue";
import { NonFoodReceiptRollup } from "~/components/review/non-food-cue";
import { ReconciliationCue } from "~/components/review/reconciliation-cue";
import {
	type LinesSum,
	ReviewDetailsPanel,
} from "~/components/review/review-details-panel";
import { ReviewItemRow } from "~/components/review/review-item-row";
import { ReviewPreview } from "~/components/review/review-preview";
import { ReviewSaveBar } from "~/components/review/review-save-bar";
import { Panel } from "~/components/ui/panel";
import { Toast } from "~/components/ui/toast";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { formatCurrency } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	createReceiptDraft,
	toExtractedReceipt,
	validateDraft,
} from "~/lib/receipt-draft";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import { reconcileDraft } from "~/lib/review-reconciliation";
import { describeDraftChanges } from "~/lib/saved-receipt-draft";

interface ReceiptEditFormProps {
	extracted: ExtractedReceipt;
	previewUrl: string | null;
	filename: string | null;
	knownSubcategories: Record<string, string[]>;
	knownProductTypes: Record<string, string[]>;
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
	knownSubcategories,
	knownProductTypes,
	viewHref,
	serverError,
}: ReceiptEditFormProps) {
	const { draft, actions } = useReceiptDraft(extracted);
	// Same seed `useReceiptDraft` built from, so line ids line up for the diff.
	const original = useMemo(() => createReceiptDraft(extracted), [extracted]);
	const changes = useMemo(
		() => describeDraftChanges(original, draft),
		[original, draft],
	);

	const [clientError, setClientError] = useState<string | null>(null);
	const [serverErrorDismissed, setServerErrorDismissed] = useState(false);
	const navigation = useNavigation();
	const navigate = useNavigate();
	const submit = useSubmit();
	const isSaving = navigation.state !== "idle" && navigation.formMethod != null;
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
	const showReconciliationCue =
		totalEntered && !reconciliation.matches && gapKey !== dismissedGapKey;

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

	const gapLabel = formatCurrency(
		Math.abs(reconciliation.gapCents),
		draft.currency,
	);
	const linesSum: LinesSum = {
		text: formatCurrency(reconciliation.linesTotalCents, draft.currency),
		badge: reconciliation.matches
			? { label: "Matches", tone: "success" }
			: !totalEntered
				? { label: "Enter a total to check", tone: "neutral" }
				: showReconciliationCue
					? {
							label: `${gapLabel} ${reconciliation.gapCents > 0 ? "short" : "over"}`,
							tone: "warning",
						}
					: null,
	};

	const flaggedItemCount = draft.items.filter(
		(entry) => entry.item.pantryRelevant === false,
	).length;

	function handleAddMissingLine() {
		actions.addItem();
		requestAnimationFrame(() => {
			document
				.getElementById("add-item")
				?.scrollIntoView({ behavior: "smooth", block: "center" });
		});
	}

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
		submit(fd, { method: "post" });
	}

	const changeCount = changes.length;
	const headline = isSaving
		? "Saving…"
		: changeCount === 0
			? "No changes yet"
			: `${changeCount} ${changeCount === 1 ? "change" : "changes"}`;

	return (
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
				<div className="lg:sticky lg:top-4">
					<ReviewPreview
						previewUrl={previewUrl}
						filename={filename ?? "receipt"}
					/>
				</div>

				<div className="flex min-w-0 flex-col gap-6">
					<ReviewDetailsPanel
						store={draft.store}
						transactionDate={draft.transactionDate}
						currency={draft.currency}
						totalPaidInput={draft.totalPaidInput}
						itemCount={draft.items.length}
						linesSum={linesSum}
						totalPaidWarning={showReconciliationCue}
						cue={
							showReconciliationCue ? (
								<ReconciliationCue
									linesTotalCents={reconciliation.linesTotalCents}
									totalPaidCents={draft.totalPaidCents}
									excludedCents={draft.excludedCents}
									currency={draft.currency}
									onAddLine={handleAddMissingLine}
									onLeaveAsIs={() => setDismissedGapKey(gapKey)}
								/>
							) : undefined
						}
						dateCue={
							showDateCue ? (
								<DatePlausibilityCue
									transactionDate={draft.transactionDate}
									yearCheck={yearCheck}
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
					/>

					<Panel
						title={`Items · ${draft.items.length}`}
						divided
						footer={
							<button
								id="add-item"
								type="button"
								className="btn btn-outline btn-sm"
								onClick={actions.addItem}
							>
								Add an item
							</button>
						}
					>
						{draft.items.map((entry, index) => (
							<ReviewItemRow
								key={entry.id}
								entry={entry}
								index={index}
								canRemove={draft.items.length > 1}
								knownSubcategories={knownSubcategories}
								knownProductTypes={knownProductTypes}
								onFieldChange={actions.setItemField}
								onQuantityChange={actions.setItemQuantityInput}
								onQuantityBlur={actions.commitItemQuantityInput}
								onPriceChange={actions.setItemPriceInput}
								onPriceBlur={actions.commitItemPriceInput}
								onRemove={actions.removeItem}
							/>
						))}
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
						onDiscard={() => navigate(viewHref)}
					/>
				</div>
			</div>
		</form>
	);
}
