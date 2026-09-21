import { useEffect, useMemo, useState } from "react";
import {
	data,
	redirect,
	useNavigate,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { DatePlausibilityCue } from "~/components/review/date-plausibility-cue";
import { DiscardDialog } from "~/components/review/discard-dialog";
import {
	NonFoodReceiptCue,
	NonFoodReceiptRollup,
} from "~/components/review/non-food-cue";
import { NonPurchaseCue } from "~/components/review/non-purchase-cue";
import { ReconciliationCue } from "~/components/review/reconciliation-cue";
import {
	type LinesSum,
	ReviewDetailsPanel,
} from "~/components/review/review-details-panel";
import { ReviewDuplicateNotice } from "~/components/review/review-duplicate-notice";
import { ReviewItemRow } from "~/components/review/review-item-row";
import { ReviewPreview } from "~/components/review/review-preview";
import { ReviewQueueStrip } from "~/components/review/review-queue-strip";
import { ReviewSaveBar } from "~/components/review/review-save-bar";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Panel } from "~/components/ui/panel";
import { Toast, type ToastTone } from "~/components/ui/toast";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { formatCurrency } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	deletePendingReceipt,
	discardPendingReceipt,
	getPendingReceipt,
	listPendingReceipts,
} from "~/lib/pending-receipt.server";
import {
	draftMatchesExtraction,
	toExtractedReceipt,
	validateDraft,
} from "~/lib/receipt-draft";
import { isWritableReceiptEdit } from "~/lib/receipt-write-validation";
import {
	findPossibleDuplicateReceipt,
	listProductTypeNamesBySubcategory,
	listSubcategoryNamesByCategory,
	type PossibleDuplicateReceipt,
	persistExtractedReceipts,
} from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import { nextInQueue } from "~/lib/review-queue";
import { reconcileDraft } from "~/lib/review-reconciliation";

import type { Route } from "./+types/to-review.receipt";

const ERROR_MESSAGE =
	"Something went wrong. Nothing was saved. Please try again.";

/** One non-redirect action outcome: something went wrong, nothing was saved. */
function actionError(status: number) {
	return data({ error: ERROR_MESSAGE }, { status });
}

/**
 * The other one: the save was held back because the receipt looks like one
 * already in the library. Nothing is written — the client shows the warning and
 * resubmits with `acknowledgedDuplicate` if the user wants both copies.
 */
function duplicateHold(match: PossibleDuplicateReceipt) {
	return data({ duplicateWarning: match });
}

/** The fields a content-level duplicate is matched on, from an extraction. */
function duplicateCriteria(extracted: ExtractedReceipt) {
	return {
		storeName: extracted.store.name,
		transactionDate: new Date(extracted.receipt.transactionDate),
		totalPaidCents: extracted.receipt.totalPaidCents,
		currency: extracted.receipt.currency,
	};
}

/** How a review was finished — named in the URL of wherever it goes next. */
type ReviewOutcome = "saved" | "discarded";

/**
 * Where a finished review goes: the next receipt waiting in the To review list, in the
 * order `/to-review` lists them, and only once the To review list is empty the dashboard.
 *
 * `queueBefore` is the queue as it was *before* the finished review left it —
 * its position is what "next" is relative to, and a row that is already gone
 * has none. Shared by saving and discarding: a file the user threw away is as
 * finished as one they saved.
 *
 * The outcome rides along either way. On the dashboard it is the confirmation
 * toast; on the next review it is the same toast, because a different receipt
 * filling the same form is otherwise easy to mistake for a discard that did
 * nothing.
 */
function nextReview(
	queueBefore: readonly { id: string }[],
	finishedToken: string,
	outcome: ReviewOutcome,
) {
	const next = nextInQueue(
		queueBefore.map((entry) => entry.id),
		finishedToken,
	);
	if (next) {
		return redirect(`${reviewPath(next)}&${outcome}=1`);
	}
	return redirect(`/dashboard?${outcome}=1`);
}

function reviewPath(token: string): string {
	return `/to-review/receipt?token=${encodeURIComponent(token)}`;
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const token = url.searchParams.get("token");
	if (!token) {
		return redirect("/to-review?expired=1");
	}

	const pending = await getPendingReceipt(token, user.id);
	if (!pending) {
		return redirect("/to-review?expired=1");
	}

	// Where this review sits in the To review list, in the order `/to-review` lists it.
	// Shares the layout loader's read of the same queue (its nav count).
	const queue = await listPendingReceipts(user.id, { request });
	const queueIds = queue.map((entry) => entry.id);
	const position = queueIds.indexOf(token) + 1;

	// The subcategory select offers the canonical vocabulary plus everything
	// already stored, so a name accepted once is offered thereafter. Global
	// taxonomy table, no user scoping — see the query's own comment. The
	// product-type suggestions are the same shape, one level down.
	//
	// The duplicate check runs alongside it: same shop, date and total as a
	// receipt already saved means this is probably the same purchase, whatever
	// the two photos looked like. Advisory — the page shows it, the user decides.
	const [knownSubcategories, knownProductTypes, possibleDuplicate] =
		await Promise.all([
			listSubcategoryNamesByCategory(),
			listProductTypeNamesBySubcategory(),
			findPossibleDuplicateReceipt(
				user.id,
				duplicateCriteria(pending.extracted),
			),
		]);

	return {
		token,
		position,
		queueLength: queue.length,
		// "Skip for now" — the next review in To review order, or null when this is
		// the only one waiting.
		skipToToken: nextInQueue(queueIds, token),
		knownSubcategories,
		knownProductTypes,
		filename: pending.filename,
		// When the scan happened — shown in the discard dialog so the user can
		// be sure which receipt they are throwing away.
		createdAt: pending.createdAt,
		// The picture of the receipt, rendered beside the fields. Cloudinary
		// made it at upload time; `CLOUDINARY_CLOUD_NAME` is server-only, so a
		// component could not compose this URL even if it wanted to.
		previewUrl: pending.previewUrl,
		extracted: pending.extracted,
		// A saved receipt this one looks like a second copy of, or null. Re-checked
		// authoritatively in the action against the edited draft.
		possibleDuplicate: possibleDuplicate ?? null,
	};
}

export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);

	if (request.method !== "POST") {
		return actionError(405);
	}

	const formData = await request.formData();
	const token = formData.get("token");
	const intent = formData.get("intent");

	if (typeof token !== "string") {
		return actionError(400);
	}

	const pending = await getPendingReceipt(token, user.id);
	if (!pending) {
		return redirect("/to-review?expired=1");
	}

	// "This is not a receipt I want to keep" — the Discard button.
	// Unlike saving, this takes the Cloudinary blob with it:
	// nothing else references it, and leaving it would reserve that file's
	// content hash as a false duplicate for the rest of the TTL.
	if (intent === "discard") {
		const queue = await listPendingReceipts(user.id);
		await discardPendingReceipt(token, user.id);
		// On mobile, hopping to the next queued receipt just re-triggers the same
		// awkward small-screen review the user is trying to get out of — send
		// them back to the To review list list instead. Desktop keeps advancing the queue.
		if (formData.get("mobile") === "1") {
			return redirect("/to-review");
		}
		return nextReview(queue, token, "discarded");
	}

	const payloadStr = formData.get("payload");
	if (typeof payloadStr !== "string") {
		return actionError(400);
	}

	let edited: ExtractedReceipt;
	try {
		edited = JSON.parse(payloadStr) as ExtractedReceipt;
	} catch {
		return actionError(400);
	}

	// The client's own `validateDraft` would have caught most of this — kept
	// here too because the action trusts nothing from the payload. Money must
	// be integer cents and quantities finite (both feed `toNetLine`'s
	// arithmetic), and each line's category must be a taxonomy id, or
	// `findOrCreateCategory` (`receipts.server.ts`) would mint a global
	// category row from whatever string was posted.
	if (!isWritableReceiptEdit(edited)) {
		return actionError(400);
	}

	// The one check here that is not just a mirror of the client's. A year
	// outside `2000 … now` is a misread, not an old receipt, and this is the
	// last place it can be stopped: there is no screen that edits a saved
	// receipt, so such a date stays in the database until someone deletes the
	// row by hand — and while it is there it is the earliest receipt on record,
	// which is what the dashboard anchors "All time" and "By month" to. Unlike
	// the failures above, the message names what to do: the user is looking at
	// the photo and the date field, and correcting it is the whole fix.
	const yearCheck = checkTransactionYear(edited.receipt.transactionDate);
	if (!yearCheck.inRange) {
		return data({ error: transactionYearMessage(yearCheck) }, { status: 400 });
	}

	const userId = user.id;

	// Same shop, date and total as a receipt already saved: hold the save and
	// let the client warn. The loader ran this too, but the draft may have been
	// edited since — or a receipt saved from another tab in between — so the
	// action is the authority. `acknowledgedDuplicateId` is the resubmit after
	// the user has seen the warning for that exact receipt and wants both copies;
	// scoped to the one id so editing the draft into a different match warns
	// afresh rather than riding through on a stale acknowledgement.
	const acknowledgedDuplicateId = formData.get("acknowledgedDuplicateId");
	const duplicate = await findPossibleDuplicateReceipt(
		userId,
		duplicateCriteria(edited),
	);
	if (duplicate && duplicate.id !== acknowledgedDuplicateId) {
		return duplicateHold(duplicate);
	}

	// The PDF is already in Cloudinary — it was stored, and checked against the
	// user's existing receipts, before this review page was ever rendered. All
	// that is left is to persist the edited extraction alongside a pointer back
	// to that stored file.
	try {
		await persistExtractedReceipts(
			[
				{
					data: edited,
					source: {
						publicId: pending.cloudinaryPublicId,
						filename: pending.filename,
						contentType: pending.contentType,
					},
				},
			],
			userId,
		);
	} catch {
		return actionError(500);
	}

	// Ends the review only: the stored PDF stays, and is what makes a later
	// upload of the same file a duplicate. The queue is read first, while this
	// review still has a place in it to be "next" after.
	const queue = await listPendingReceipts(userId);
	await deletePendingReceipt(token, userId);

	return nextReview(queue, token, "saved");
}

/** The toast a review opens with when the previous one just ended. */
const CONFIRMATION: Record<
	ReviewOutcome,
	{ tone: ToastTone; message: string }
> = {
	saved: { tone: "success", message: "Receipt saved. Here's the next one." },
	discarded: {
		tone: "neutral",
		message: "Receipt discarded. Here's the next one.",
	},
};

/**
 * Working the To review list advances by redirecting to `/to-review/receipt?token=<next>`, which
 * changes a search param without unmounting the route — so React keeps the same
 * component instance and `useReceiptDraft`'s `useState` initializer, seeded once,
 * never re-runs. Keying the form on the token forces a fresh mount per receipt,
 * so the draft, the client-side error and the in-flight drag all reset. Same
 * token (e.g. `actionData` arriving after a failed save) keeps the instance.
 */
export default function ReviewReceipt({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	return (
		<ReviewReceiptForm
			key={loaderData.token}
			loaderData={loaderData}
			actionData={actionData}
		/>
	);
}

function ReviewReceiptForm({
	loaderData,
	actionData,
}: Pick<Route.ComponentProps, "loaderData" | "actionData">) {
	const {
		token,
		position,
		queueLength,
		skipToToken,
		filename,
		previewUrl,
		extracted,
		knownSubcategories,
		knownProductTypes,
		createdAt,
		possibleDuplicate,
	} = loaderData;
	const { draft, actions } = useReceiptDraft(extracted);
	const [clientError, setClientError] = useState<string | null>(null);
	const [discardOpen, setDiscardOpen] = useState(false);
	const navigation = useNavigation();
	const navigate = useNavigate();
	const submit = useSubmit();
	const [searchParams, setSearchParams] = useSearchParams();

	// `?saved=1` / `?discarded=1` — the review before this one just ended (see
	// `nextReview`). Read once on mount, which is once per receipt since the
	// form is keyed on the token, and stripped straight back off the URL so a
	// refresh doesn't replay it — same shape as the dashboard's confirmation.
	const [confirmation, setConfirmation] = useState<ReviewOutcome | null>(() => {
		if (searchParams.get("saved") === "1") return "saved";
		if (searchParams.get("discarded") === "1") return "discarded";
		return null;
	});
	// Runs once, off the URL this receipt mounted with.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (searchParams.has("saved") || searchParams.has("discarded")) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("saved");
					next.delete("discarded");
					return next;
				},
				{ replace: true },
			);
		}
	}, []);

	const isSaving = navigation.state !== "idle" && navigation.formMethod != null;
	const serverError =
		actionData && "error" in actionData ? actionData.error : null;
	// `actionData` holds the previous submission's error until the new one
	// lands — nothing clears it in between — so a second identical failure
	// would otherwise look exactly like the first one still sitting there.
	// Re-armed the instant a save starts (rather than only on dismiss) so the
	// toast visibly drops out and back in around every retry, same as
	// `clientError` already does by being nulled at the top of `handleSubmit`.
	const [serverErrorDismissed, setServerErrorDismissed] = useState(false);
	useEffect(() => {
		if (isSaving) setServerErrorDismissed(false);
	}, [isSaving]);
	const showServerError =
		!isSaving && serverError != null && !serverErrorDismissed;
	const errorMessage = clientError ?? (showServerError ? serverError : null);

	// The receipt looks like one already saved: the loader's hit, or a fresher
	// one the action found against the edited draft. The notice is purely
	// informational — the choice is the page's existing Discard (it's the same
	// one) and Save (keep both). Saving sends this id as the acknowledgement, so
	// the action lets it through; editing the draft into a *different* match
	// makes the action hold again with the new one.
	const duplicateMatch =
		actionData && "duplicateWarning" in actionData
			? actionData.duplicateWarning
			: possibleDuplicate;
	const showDuplicateNotice = duplicateMatch != null;

	const inQueue = queueLength > 1 && position > 0;

	const flaggedItemCount = draft.items.filter(
		(entry) => entry.item.pantryRelevant === false,
	).length;
	// Every line non-food is a receipt-level "discard this" warning, like the
	// duplicate and non-purchase notices; a partial flag is line-level advice
	// and sits with the items instead.
	const [dismissedAllNonFood, setDismissedAllNonFood] = useState(false);
	const allNonFood =
		flaggedItemCount > 0 && flaggedItemCount === draft.items.length;
	const showAllNonFoodCue = allNonFood && !dismissedAllNonFood;

	// The `total` reconciliation oracle, re-run live over the current draft on
	// every edit — the stored snapshot goes stale the moment a price changes.
	const reconciliation = useMemo(() => reconcileDraft(draft), [draft]);
	// A blank total parses to 0 cents, which would flash a bogus gap while the
	// field is being retyped — so hold the cue until a total is entered.
	const totalEntered = draft.totalPaidInput.trim() !== "";
	// "Leave it — this is right" dismisses the gap it was shown for. A later edit
	// that moves the gap re-arms the cue; the same gap stays dismissed.
	const [dismissedGapCents, setDismissedGapCents] = useState<number | null>(
		null,
	);
	const showReconciliationCue =
		totalEntered &&
		!reconciliation.matches &&
		reconciliation.gapCents !== dismissedGapCents;

	// A model misread that garbles the transaction date's year is otherwise
	// invisible — the date field looks like any other. Re-run live, same shape
	// as the reconciliation cue above: dismissing it is per exact date value, so
	// editing the field re-arms the cue only if the new value is also
	// implausible.
	const datePlausibility = useMemo(
		() => checkTransactionDatePlausibility(draft.transactionDate),
		[draft.transactionDate],
	);
	const [dismissedImplausibleDate, setDismissedImplausibleDate] = useState<
		string | null
	>(null);
	// The hard tier of the same check: a year that could not be a receipt's at
	// all. The action refuses it, so letting this one be dismissed would only
	// walk the user into a failed Save — the cue stays on screen and drops its
	// dismiss button instead. Every year this covers is already implausible by
	// the soft check, so it only ever changes the cue that is showing anyway.
	const yearCheck = useMemo(
		() => checkTransactionYear(draft.transactionDate),
		[draft.transactionDate],
	);
	const showDateCue =
		!datePlausibility.plausible &&
		(!yearCheck.inRange || draft.transactionDate !== dismissedImplausibleDate);

	// Pass 2 read this as maybe not a purchase receipt at all — a coupon or
	// information slip. The corroborated case (nothing was paid) is refused at
	// ingest and never reaches review; what lands here is its unaided suspicion
	// about a receipt with a real total, so it is a dismissible cue, not a
	// block. `=== false`: a pending row written before the field existed, and
	// replayed now, has no value for it.
	const [dismissedNonPurchase, setDismissedNonPurchase] = useState(false);
	const showNonPurchaseCue =
		extracted.receipt.isPurchase === false && !dismissedNonPurchase;

	// The still-open dismissible cues, in the order they sit on the page —
	// "Jump to it" always lands on the first one. A duplicate/non-purchase
	// notice with no numeric cue never "un-blocks" this list; it is answered by
	// Save itself ("Save anyway"), not by scrolling to it.
	const openCheckIds = [
		showNonPurchaseCue && "non-purchase-cue",
		showDateCue && "date-plausibility-cue",
		showReconciliationCue && "reconciliation-cue",
	].filter((id): id is string => typeof id === "string");

	function handleJumpToCheck() {
		const target = document.getElementById(openCheckIds[0]);
		target?.scrollIntoView({ behavior: "smooth", block: "center" });
		target?.focus({ preventScroll: true });
	}

	const gapLabel = `${formatCurrency(
		Math.abs(reconciliation.gapCents),
		draft.currency,
	)}`;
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
					: { label: `${gapLabel} difference`, tone: "neutral" },
	};

	/** "Add a missing line" from the cue: append a row and bring it into view. */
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
		// The year gate lives here rather than in `validateDraft`, which cannot
		// reach `review-date-plausibility` without `receipt-draft` and it
		// importing each other. The action checks it again regardless; this is
		// only so Save answers on the spot instead of after a round trip.
		const problem =
			validateDraft(draft) ??
			(yearCheck.inRange ? null : transactionYearMessage(yearCheck));
		setClientError(problem);
		if (problem) return;

		const fd = new FormData();
		fd.set("token", token);
		fd.set("payload", JSON.stringify(toExtractedReceipt(draft)));
		// The warning is on screen when this fires, so a Save is the user's
		// answer to it: carry the matched id so the action lets it through.
		// Scoped to the id the notice is showing — an edit into a different
		// match makes the action hold again.
		if (duplicateMatch) {
			fd.set("acknowledgedDuplicateId", duplicateMatch.id);
		}
		submit(fd, { method: "post" });
	}

	/**
	 * Discarding throws away an extraction that has already been paid for and
	 * a file that cannot be recovered, and it is one click away from Save — so
	 * it opens a confirmation dialog first. The draft is never sent: there is
	 * nothing to persist.
	 */
	/** "Keep reviewing" on a discard warning: the scan is fine, so bring the photo into view. */
	function scrollToPhoto() {
		document
			.getElementById("receipt-photo")
			?.scrollIntoView({ behavior: "smooth", block: "nearest" });
	}

	function handleKeepReviewing() {
		setDismissedAllNonFood(true);
		scrollToPhoto();
	}

	function handleDiscard() {
		setDiscardOpen(true);
	}

	/**
	 * "Skip for now" on the queue strip: move to the next review in the To review list
	 * without saving this one. `pending_receipts.extracted` still holds the
	 * original extraction, so this review re-opens unchanged later — but any
	 * edits made in this sitting are dropped, so confirm first when the draft
	 * has diverged. An untouched skip stays frictionless. This is not the
	 * destructive-discard path (no paid file is deleted), so a `confirm()` is
	 * proportionate here.
	 */
	function handleSkip() {
		if (!skipToToken) return;
		const edited = !draftMatchesExtraction(draft, extracted);
		if (
			edited &&
			!window.confirm(
				"Skip to the next receipt? Your unsaved changes to this one will be lost.",
			)
		) {
			return;
		}
		navigate(reviewPath(skipToToken));
	}

	/**
	 * "Review later": leave without saving or discarding — the scan stays in the
	 * To review list, re-opening unchanged from its stored extraction. Edits made
	 * in this sitting are dropped, so confirm first when the draft has diverged.
	 */
	function handleReviewLater() {
		const edited = !draftMatchesExtraction(draft, extracted);
		if (
			edited &&
			!window.confirm(
				"Leave this receipt for later? Your unsaved changes will be lost.",
			)
		) {
			return;
		}
		navigate("/to-review");
	}

	function handleConfirmDiscard() {
		const fd = new FormData();
		fd.set("token", token);
		fd.set("intent", "discard");
		// The action can't see viewport size — tell it whether this is the
		// small-screen layout (same `sm` breakpoint the rest of the app hides
		// desktop-only UI at) so it can send a mobile discard to the To review list list
		// instead of the next queued receipt.
		if (!window.matchMedia("(min-width: 640px)").matches) {
			fd.set("mobile", "1");
		}
		submit(fd, { method: "post" });
	}

	// "Save anyway" while the duplicate notice is up — the notice supplies the
	// warning, this button is the "keep it regardless" answer, and it still
	// works in one click.
	const saveLabel = showDuplicateNotice
		? "Save anyway"
		: inQueue
			? "Save · next receipt"
			: "Save receipt";

	return (
		<main className="container mx-auto max-w-6xl">
			<form onSubmit={handleSubmit} className="flex flex-col gap-6">
				{inQueue && (
					<div className="hidden sm:block">
						<ReviewQueueStrip
							position={position}
							total={queueLength}
							onSkip={skipToToken ? handleSkip : undefined}
						/>
					</div>
				)}

				<div className="flex flex-col gap-2">
					<h1 className="text-2xl font-semibold tracking-tight">
						Review this receipt
					</h1>
				</div>

				{confirmation && !errorMessage && (
					<Toast
						tone={CONFIRMATION[confirmation].tone}
						onDismiss={() => setConfirmation(null)}
					>
						{CONFIRMATION[confirmation].message}
					</Toast>
				)}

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

				{showDuplicateNotice && (
					<ReviewDuplicateNotice
						store={duplicateMatch.store}
						transactionDate={duplicateMatch.transactionDate}
						totalPaidCents={duplicateMatch.totalPaidCents}
						currency={duplicateMatch.currency}
					/>
				)}

				{showNonPurchaseCue && (
					<NonPurchaseCue
						onDiscard={handleDiscard}
						onLeaveAsIs={() => {
							setDismissedNonPurchase(true);
							scrollToPhoto();
						}}
					/>
				)}

				{showAllNonFoodCue && (
					<NonFoodReceiptCue
						onDiscard={handleDiscard}
						onKeepReviewing={handleKeepReviewing}
					/>
				)}

				<div className="grid items-start gap-7 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
					{/* Sticky so the paper stays in view while the fields scroll past it. */}
					<div id="receipt-photo" className="lg:sticky lg:top-4">
						<ReviewPreview previewUrl={previewUrl} filename={filename} />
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
										onLeaveAsIs={() =>
											setDismissedGapCents(reconciliation.gapCents)
										}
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

						{!showAllNonFoodCue && (
							<NonFoodReceiptRollup
								flaggedCount={flaggedItemCount}
								itemCount={draft.items.length}
							/>
						)}

						<Panel
							title={`Items · ${draft.items.length}`}
							meta="Only flagged items are expanded"
							divided
							footer={
								<p className="text-sm text-base-content/70">
									Scan missed an item?{" "}
									<button
										id="add-item"
										type="button"
										className="text-link focus-ring font-medium"
										onClick={actions.addItem}
									>
										Add item
									</button>
								</p>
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
									collapsible
									currency={draft.currency}
								/>
							))}
						</Panel>

						<ReviewSaveBar
							headline={
								isSaving ? (
									"Saving…"
								) : openCheckIds.length > 0 ? (
									<>
										{openCheckIds.length}{" "}
										{openCheckIds.length === 1 ? "check" : "checks"} still open
										·{" "}
										<button
											type="button"
											className="text-link focus-ring"
											onClick={handleJumpToCheck}
										>
											Jump to {openCheckIds.length === 1 ? "it" : "the first"} ↑
										</button>
									</>
								) : undefined
							}
							saveLabel={saveLabel}
							saveLabelShort={showDuplicateNotice ? "Save anyway" : "Save"}
							isSaving={isSaving}
							onDiscard={handleDiscard}
							onLater={handleReviewLater}
						/>
					</div>
				</div>
			</form>

			<DiscardDialog
				open={discardOpen}
				storeName={draft.store.name}
				transactionDate={draft.transactionDate}
				totalPaidCents={draft.totalPaidCents}
				currency={draft.currency}
				itemCount={draft.items.length}
				createdAt={createdAt}
				previewUrl={previewUrl}
				onCancel={() => setDiscardOpen(false)}
				onKeepForLater={() => navigate("/to-review")}
				onConfirm={handleConfirmDiscard}
				isSaving={isSaving}
			/>
		</main>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load this review"
			description="Nothing was saved. Try opening it again from To review."
			to="/to-review"
			label="Back to To review"
		/>
	);
}
