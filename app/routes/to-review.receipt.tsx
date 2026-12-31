import { useEffect, useId, useMemo, useRef, useState } from "react";
import { data, Form, redirect, useNavigation, useSubmit } from "react-router";
import {
	DatePlausibilityCue,
	SwappedDateCue,
} from "~/components/review/date-plausibility-cue";
import { DiscardDialog } from "~/components/review/discard-dialog";
import { NonFoodReceiptCue } from "~/components/review/non-food-cue";
import { NonPurchaseCue } from "~/components/review/non-purchase-cue";
import {
	belowPinnedPhoto,
	PinnedReceiptPhoto,
} from "~/components/review/pinned-receipt-photo";
import { ReviewDetailsPanel } from "~/components/review/review-details-panel";
import { ReviewDuplicateNotice } from "~/components/review/review-duplicate-notice";
import { ReviewItemsPanel } from "~/components/review/review-items-panel";
import {
	DemoSaveBar,
	ReviewSaveBar,
} from "~/components/review/review-save-bar";
import { UnsavedChangesDialog } from "~/components/review/unsaved-changes-dialog";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { FlashToast } from "~/components/ui/flash-toast";
import { Toast } from "~/components/ui/toast";
import { useIsDemo } from "~/hooks/use-is-demo";
import { useKeptDraft } from "~/hooks/use-kept-draft";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { useUnsavedChangesGuard } from "~/hooks/use-unsaved-changes-guard";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import {
	type FlashToast as FlashToastData,
	readFlash,
	redirectWithToast,
} from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";
import { LATER_FALLBACK, laterDestination } from "~/lib/later-destination";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { asPacksSold } from "~/lib/pack-size";
import {
	deletePendingReceipt,
	discardPendingReceipt,
	getPendingReceipt,
	listPendingReceiptIds,
	savePendingReceiptDraft,
} from "~/lib/pending-receipt.server";
import {
	draftMatchesExtraction,
	draftsMatch,
	toExtractedReceipt,
} from "~/lib/receipt-draft";
import { parseReceiptDraftJson } from "~/lib/receipt-draft-schema";
import {
	describeUnfinished,
	validateDraft,
} from "~/lib/receipt-draft-validation";
import { isWritableReceiptEdit } from "~/lib/receipt-write-validation";
import {
	findPossibleDuplicateReceipt,
	getTypedPackSizesForUser,
	listAddedProductNames,
	type PossibleDuplicateReceipt,
	persistExtractedReceipts,
	withLearnedClassifications,
	withParkedUpToDate,
} from "~/lib/receipts.server";
import { withRememberedPackSizes } from "~/lib/remembered-pack-sizes";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	onSameDay,
	seedWithDateSwap,
	summaryDateStatus,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import { nextInQueue } from "~/lib/review-queue";
import { reconcileDraft, totalsStatus } from "~/lib/review-reconciliation";

import { toastWords } from "~/lib/toast-words";

import type { Route } from "./+types/to-review.receipt";

const ERROR_MESSAGE = "That didn't go through. Nothing was saved. Try again.";

/** One non-redirect action outcome: the request failed, nothing was written. */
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

/**
 * An extraction as review opens it: packs read as a weight put right, each
 * item's learned classification, and the sizes typed on earlier purchases.
 */
async function withWhatWasLearned(
	extracted: ExtractedReceipt,
	userId: string,
): Promise<ExtractedReceipt> {
	const { receipt } = extracted;
	const [classified, typedSizes] = await Promise.all([
		withLearnedClassifications(
			{
				...extracted,
				receipt: { ...receipt, items: receipt.items.map(asPacksSold) },
			},
			userId,
		),
		getTypedPackSizesForUser(userId),
	]);
	return withRememberedPackSizes(classified, typedSizes);
}

/** How a review was finished — the toast wherever it goes next says which. */
type ReviewOutcome = "saved" | "discarded";

/**
 * Said when a discard's answer never arrived (see `clientAction`). Shown in the
 * discard dialog, which is still open. Discarding again is safe either way: a
 * receipt that is already gone sends the retry to To review.
 */
const DISCARD_UNCONFIRMED_MESSAGE =
	"Couldn't confirm the discard — this receipt may already be gone. Discarding it again is safe.";

/**
 * Where "Review later" lands, and what it says there. Not "saved": that word
 * belongs to Save, which makes the receipt count — this only parks the review.
 */
const LATER_TOAST = {
	tone: "neutral",
	picture: "later",
	title: "Changes kept",
	text: "This receipt waits in To review.",
} as const;

/**
 * What the page a finished review lands on says about it. Landing on the next
 * review gets its own wording, because a different receipt filling the same
 * form is otherwise easy to mistake for a discard that did nothing.
 */
const OUTCOME_TOAST: Record<
	ReviewOutcome,
	Record<"next" | "elsewhere", Omit<FlashToastData, "id">>
> = {
	saved: {
		next: {
			tone: "success",
			picture: "saved",
			title: "Receipt saved",
			text: "Here's the next one.",
		},
		elsewhere: {
			tone: "success",
			picture: "saved",
			title: "Receipt saved",
			text: "It counts towards your spending.",
		},
	},
	// Not a win, just a thing that happened — hence the quiet tone.
	discarded: {
		next: {
			tone: "neutral",
			picture: "binned",
			title: "Receipt discarded",
			text: "Here's the next one.",
		},
		elsewhere: {
			tone: "neutral",
			picture: "binned",
			title: "Receipt discarded",
			text: "Its items and photo are gone.",
		},
	},
};

/** Where a review link that leads nowhere (no token, or one gone) ends up. */
function missingReview() {
	return redirectWithToast("/to-review", {
		tone: "warning",
		picture: "missing",
		title: "Couldn't find that receipt",
		text: "You may have saved or discarded it already.",
	});
}

/**
 * Where "Save and next" and a discard go: the next receipt waiting in the To
 * review list, in the order `/to-review` lists them, and only once the To review
 * list is empty the dashboard. A plain Save goes to `afterSave` instead.
 *
 * `queueBefore` is the queue's ids as they were *before* the finished review
 * left it — its position is what "next" is relative to, and a row that is
 * already gone has none.
 */
function nextReview(
	queueBefore: readonly string[],
	finishedToken: string,
	outcome: ReviewOutcome,
) {
	const next = nextInQueue(queueBefore, finishedToken);
	if (next) {
		return redirectWithToast(reviewPath(next), OUTCOME_TOAST[outcome].next);
	}
	return redirectWithToast("/dashboard", OUTCOME_TOAST[outcome].elsewhere);
}

/**
 * Where a plain Save goes: it ends the review without committing to the next
 * one. Back to the To review list while others are waiting there — the user
 * picks what, if anything, comes next — and to the dashboard once it's empty.
 */
function afterSave(queueBefore: readonly string[], savedToken: string) {
	const othersWaiting = queueBefore.some((id) => id !== savedToken);
	return redirectWithToast(
		othersWaiting ? "/to-review" : "/dashboard",
		OUTCOME_TOAST.saved.elsewhere,
	);
}

function reviewPath(token: string): string {
	return `/to-review/receipt?token=${encodeURIComponent(token)}`;
}

export function meta() {
	return [{ title: "Review · Receipts Scanner" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);

	const url = new URL(request.url);
	const token = url.searchParams.get("token");
	if (!token) {
		return missingReview();
	}

	const pending = await getPendingReceipt(token, user.id);
	if (!pending) {
		return missingReview();
	}

	// A date that looks read with its year and day the wrong way round starts
	// the form out swapped — see `seedWithDateSwap`. Decided here, once, on one
	// clock, rather than in the component, where the server render and
	// hydration would each judge it against their own; and before the
	// duplicate check below, so that compares the date the form shows.
	const { seed, swap: dateSwap } = seedWithDateSwap(pending.extracted);
	// A review parked with "Review later" reopens as it was left. Its own
	// choices stand: no date swap rewrites it and no learned alias overrides
	// it, apart from what has moved on since (`withParkedUpToDate`). The swap is still worked out from the read date above, so its cue
	// shows while the draft is on the swapped day — again even if "It's
	// correct" was ticked before parking, since the draft doesn't carry that.
	const { draft: parked } = pending;
	const demo = isDemoUser(user);

	// None of these depends on another, so they all run concurrently.
	//
	// The queue (only ids, not every row's `extracted` JSON) says whether
	// another receipt is waiting after this one — "Save and next" only shows
	// when there is.
	//
	// The products this account has added are offered beside the product list,
	// which the page has already.
	//
	// The duplicate check runs alongside it: same shop, date and total as a
	// receipt already saved means this is probably the same purchase, whatever
	// the two photos looked like. Advisory — the page shows it, the user decides.
	//
	// The flash is the toast for the review that just ended, when this one is
	// the "next" it advanced to.
	//
	// Each item's classification is swapped for the one its learned alias
	// would save it under, so the page shows exactly what Save writes. Done
	// here rather than at ingest so a fix made on another receipt since this
	// one was scanned is already reflected. Sizes typed on earlier purchases
	// are filled in with it, for the same reason.
	const [queue, addedProducts, possibleDuplicate, flash, extracted, draft] =
		await Promise.all([
			listPendingReceiptIds(user.id),
			listAddedProductNames(user.id),
			findPossibleDuplicateReceipt(
				user.id,
				duplicateCriteria(parked ? toExtractedReceipt(parked) : seed),
			),
			readFlash(request),
			// The demo keeps the sample as written, whatever other accounts have
			// taught the shared aliases.
			parked || demo ? seed : withWhatWasLearned(seed, user.id),
			parked && !demo ? withParkedUpToDate(parked, user.id) : parked,
		]);
	const hasNext = nextInQueue(queue, token) !== null;

	return data(
		{
			token,
			hasNext,
			addedProducts,
			filename: pending.filename,
			// The picture of the receipt, rendered beside the fields. Cloudinary
			// made it at upload time; `CLOUDINARY_CLOUD_NAME` is server-only, so a
			// component could not compose this URL even if it wanted to.
			previewUrl: pending.previewUrl,
			extracted,
			// What the form reopens with when the review was parked, or null.
			draft,
			// The read date `extracted` was moved off, or null — for the cue that
			// says so and offers it back.
			dateSwap,
			// A saved receipt this one looks like a second copy of, or null. Re-checked
			// authoritatively in the action against the edited draft.
			possibleDuplicate: possibleDuplicate ?? null,
			toast: flash.toast,
		},
		{ headers: flash.headers },
	);
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = context.get(userContext);

	if (request.method !== "POST") {
		return actionError(405);
	}

	const formData = await readFormData(request);
	const token = formData.get("token");
	const intent = formData.get("intent");

	if (typeof token !== "string") {
		return actionError(400);
	}

	const pending = await getPendingReceipt(token, user.id);
	if (!pending) {
		return missingReview();
	}

	// "This is not a receipt I want to keep" — the Discard button.
	// Unlike saving, this takes the Cloudinary blob with it:
	// nothing else references it, and leaving it would reserve that file's
	// content hash as a false duplicate for the rest of the TTL.
	if (intent === "discard") {
		const queue = await listPendingReceiptIds(user.id);
		await discardPendingReceipt(token, user.id);
		// On mobile, hopping to the next queued receipt just re-triggers the same
		// awkward small-screen review the user is trying to get out of — send
		// them back to the To review list instead. Desktop keeps advancing the queue.
		if (formData.get("mobile") === "1") {
			return redirect("/to-review");
		}
		return nextReview(queue, token, "discarded");
	}

	// "Keep changes" in the leave dialog — after Review later, a nav link or
	// Back: park the form's state on the row and go where it was heading.
	// Nothing is checked beyond its shape — an unfinished review is the point —
	// and Save checks everything when it is finally pressed. Only To review
	// says so: it is where the receipt now waits, and most other pages show no
	// toast at all.
	if (intent === "later") {
		const payload = formData.get("draft");
		const draft =
			typeof payload === "string" ? parseReceiptDraftJson(payload) : null;
		if (!draft) {
			return actionError(400);
		}
		try {
			await savePendingReceiptDraft(token, user.id, draft);
		} catch {
			return actionError(500);
		}
		const destination = laterDestination(formData.get("to"));
		return destination === LATER_FALLBACK
			? redirectWithToast(LATER_FALLBACK, LATER_TOAST)
			: redirect(destination);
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
	// arithmetic), and each line's category and subcategory must be a pair
	// from the fixed taxonomy, which `fileItem` (`product-rows.server.ts`)
	// would otherwise refuse mid-save.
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
					// Read from the pending row, never the payload: it is the
					// models' answer, which the browser has no say in.
					extraction: pending.extractionRecord && {
						record: pending.extractionRecord,
						source: pending.source,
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
	const queue = await listPendingReceiptIds(userId);
	await deletePendingReceipt(token, userId);

	return formData.get("next") === "1"
		? nextReview(queue, token, "saved")
		: afterSave(queue, token);
}

/** The three things this page submits. */
type ReviewIntent = "save" | "discard" | "later";

/**
 * A Save or Discard whose answer never arrived. iOS Safari drops an in-flight
 * request when the user switches apps, and the server finishes it anyway — so
 * the page used to land on the error boundary saying nothing was saved while
 * the receipt sat in the library.
 *
 * The browser can't tell a dropped connection from the server failing midway,
 * so any failure that isn't the server's own answer — a redirect or a thrown
 * `data()`, neither of which is an `Error` — becomes "result unknown" instead
 * of a claim about what was written. The router still revalidates afterwards:
 * if the save or discard did go through, the loader no longer finds the
 * receipt and sends the page to To review.
 */
export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	// Read from a clone up front: `serverAction` sends the original's body.
	const intent = (await request.clone().formData()).get("intent");
	try {
		return await serverAction();
	} catch (error) {
		// A navigation away aborts the request; the router drops its result.
		if (request.signal.aborted) throw error;
		if (!(error instanceof Error)) throw error;
		// Save sends no `intent`.
		const unconfirmed: ReviewIntent =
			intent === "discard" || intent === "later" ? intent : "save";
		return { unconfirmed };
	}
}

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
		hasNext,
		filename,
		previewUrl,
		extracted,
		draft: parked,
		addedProducts,
		possibleDuplicate,
		dateSwap,
		toast,
	} = loaderData;
	const demo = useIsDemo();
	const { draft, actions } = useReceiptDraft(extracted, parked);
	const [clientError, setClientError] = useState<string | null>(null);
	const [discardOpen, setDiscardOpen] = useState(false);
	const [discardOnMobile, setDiscardOnMobile] = useState(false);
	const discardFormId = useId();
	const navigation = useNavigation();
	const submit = useSubmit();
	const formRef = useRef<HTMLFormElement>(null);
	// Set by "Save and next" just before it submits the form, read (and reset)
	// by `handleSubmit` — so Enter in a field, and plain Save, stay plain Save.
	const saveAndNext = useRef(false);
	// What was last sent, for the toast that says it failed and tries it again.
	const [lastSent, setLastSent] = useState<
		{ kind: "save"; next: boolean } | { kind: "later"; to: string | null }
	>({ kind: "save", next: false });

	const isSaving = navigation.state !== "idle" && navigation.formMethod != null;
	// Measured from where the form started: a reopened parked review is
	// clean until it changes again.
	const isDirty = parked
		? !draftsMatch(draft, parked)
		: !draftMatchesExtraction(draft, extracted);
	// In the demo there is nowhere to keep the changes, so leaving just leaves.
	const unsavedChangesGuard = useUnsavedChangesGuard(isDirty && !demo);
	// The parked draft, not `extracted`: that one also moves when an item name
	// is learned on another receipt, which is no reason to lose edits.
	const basis = useMemo(() => JSON.stringify(parked), [parked]);
	const dropKeptEdits = useKeptDraft({
		id: `review:${token}`,
		basis,
		draft,
		isDirty,
		onRestore: actions.replaceDraft,
		enabled: !demo,
	});
	const savingNext = isSaving && navigation.formData?.get("next") === "1";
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
	// Set by `clientAction` when a submission's answer never arrived. Re-armed
	// with each attempt, like the server error above.
	const unconfirmed =
		!isSaving && actionData && "unconfirmed" in actionData
			? actionData.unconfirmed
			: null;
	const [unconfirmedDismissed, setUnconfirmedDismissed] = useState(false);
	useEffect(() => {
		if (isSaving) setUnconfirmedDismissed(false);
	}, [isSaving]);
	// Behind any error toast: a failed check on the next Save is the newer news.
	const showSaveUnconfirmed =
		unconfirmed === "save" && !unconfirmedDismissed && !errorMessage;
	// Only for the dialog it happened in — closing that one dismisses it.
	const showDiscardUnconfirmed =
		unconfirmed === "discard" && !unconfirmedDismissed;
	const showLaterUnconfirmed =
		unconfirmed === "later" && !unconfirmedDismissed && !errorMessage;

	// The receipt looks like one already saved: the loader's hit, or a fresher
	// one the action found against the edited draft. The notice is purely
	// informational — the choice is Discard (it's the same one) or Keep
	// reviewing (it isn't), and the page's own Save is what keeps both. Saving
	// sends this id as the acknowledgement, so the action lets it through;
	// editing the draft into a *different* match makes the action hold again
	// with the new one — and since the dismissal is keyed on the id, the
	// notice comes back for it.
	const duplicateMatch =
		actionData && "duplicateWarning" in actionData
			? actionData.duplicateWarning
			: possibleDuplicate;
	const [dismissedDuplicateId, setDismissedDuplicateId] = useState<
		string | null
	>(null);
	const showDuplicateNotice =
		duplicateMatch != null && duplicateMatch.id !== dismissedDuplicateId;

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
	// "It's correct" dismisses the gap it was ticked for. A later edit that
	// moves the gap re-arms the cue; the same gap stays dismissed — but keyed
	// on the item ids too (never reused), so removing a line and re-adding one
	// that lands on the same gap value comes back armed rather than already
	// dismissed.
	const gapKey = `${reconciliation.gapCents}:${draft.items.map((entry) => entry.id).join(",")}`;
	const [dismissedGapKey, setDismissedGapKey] = useState<string | null>(null);
	const totals = totalsStatus(reconciliation, {
		totalEntered,
		dismissed: gapKey === dismissedGapKey,
	});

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
	// The swap the form started on, until "It's correct" or the field moves
	// off its day. Its own cue rather than the one above: the swapped date is
	// plausible, so that one has nothing to say about it.
	const [swapConfirmed, setSwapConfirmed] = useState(false);
	const showSwapCue =
		dateSwap !== null &&
		!swapConfirmed &&
		onSameDay(draft.transactionDate, dateSwap.suggested);

	// Pass 2 read this as maybe not a purchase receipt at all — a coupon or
	// information slip. The corroborated case (nothing was paid) is refused at
	// ingest and never reaches review; what lands here is its unaided suspicion
	// about a receipt with a real total, so it is a dismissible cue, not a
	// block. `=== false`: a pending row written before the field existed, and
	// replayed now, has no value for it.
	const [dismissedNonPurchase, setDismissedNonPurchase] = useState(false);
	const showNonPurchaseCue =
		extracted.receipt.isPurchase === false && !dismissedNonPurchase;

	const waiting = describeUnfinished(draft);

	function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
		e.preventDefault();
		// No Save button there, but Enter in a field can still submit.
		if (demo) return;
		const advance = saveAndNext.current;
		saveAndNext.current = false;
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
		if (advance) fd.set("next", "1");
		setLastSent({ kind: "save", next: advance });
		submit(fd, { method: "post" });
	}

	/**
	 * "Keep changes" in the leave dialog: parks the review with its edits,
	 * then goes to `to`, the page the blocked navigation was heading for. A
	 * submission to this page's own URL, so the guard never fires for it.
	 */
	function keepForLater(to: string | null) {
		const fd = new FormData();
		fd.set("intent", "later");
		fd.set("token", token);
		fd.set("draft", JSON.stringify(draft));
		if (to != null) fd.set("to", to);
		setLastSent({ kind: "later", to });
		submit(fd, { method: "post" });
	}

	/** "Try again" on a toast: the same as last time, with the form as it is now. */
	function sendAgain() {
		if (lastSent.kind === "later") {
			keepForLater(lastSent.to);
			return;
		}
		saveAndNext.current = lastSent.next;
		formRef.current?.requestSubmit();
	}

	/** "Save and next": the same save, then on to the next receipt waiting. */
	function handleSaveAndNext() {
		saveAndNext.current = true;
		formRef.current?.requestSubmit();
	}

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

	/**
	 * Discarding throws away an extraction that has already been paid for and
	 * a file that cannot be recovered, and it is one click away from Save — so
	 * it opens a confirmation dialog first. The draft is never sent: there is
	 * nothing to persist.
	 */
	function handleDiscard() {
		// The action can't see viewport size — tell it whether this is the
		// small-screen layout (same `sm` breakpoint the rest of the app hides
		// desktop-only UI at) so it can send a mobile discard to the To review
		// list instead of the next queued receipt.
		setDiscardOnMobile(!window.matchMedia("(min-width: 640px)").matches);
		setDiscardOpen(true);
	}

	return (
		<main className="container mx-auto max-w-6xl">
			<form
				ref={formRef}
				onSubmit={handleSubmit}
				className="flex flex-col gap-6"
			>
				<div className="flex flex-col gap-2">
					<h1 className="text-2xl font-semibold tracking-tight">
						Review this receipt
					</h1>
				</div>

				{/* The review before this one just ended (see `nextReview`). */}
				{!errorMessage && !showSaveUnconfirmed && !showLaterUnconfirmed && (
					<FlashToast toast={toast} />
				)}

				{/* A check that failed names what to fix. A request that failed can
				 * only be sent again. */}
				{errorMessage && (
					<Toast
						tone="error"
						picture="torn"
						{...(errorMessage === ERROR_MESSAGE
							? {
									title:
										lastSent.kind === "later"
											? "Couldn't keep your changes"
											: "Couldn't save the receipt",
									text: "Nothing was saved.",
									action: { label: "Try again", onClick: sendAgain },
								}
							: toastWords(errorMessage))}
						onDismiss={() => {
							setClientError(null);
							setServerErrorDismissed(true);
						}}
					/>
				)}

				{showSaveUnconfirmed && (
					<Toast
						tone="warning"
						picture="unsure"
						title="Was the receipt saved?"
						text="We couldn't confirm it. Check before you save it again."
						action={{ label: "Check receipts", to: "/receipts" }}
						onDismiss={() => setUnconfirmedDismissed(true)}
					/>
				)}

				{showLaterUnconfirmed && (
					<Toast
						tone="warning"
						picture="unsure"
						title="Were your changes kept?"
						text="We couldn't confirm it. Keeping them again is safe."
						action={{ label: "Keep again", onClick: sendAgain }}
						onDismiss={() => setUnconfirmedDismissed(true)}
					/>
				)}

				{showDuplicateNotice && (
					<ReviewDuplicateNotice
						store={duplicateMatch.store}
						transactionDate={duplicateMatch.transactionDate}
						totalPaidCents={duplicateMatch.totalPaidCents}
						currency={duplicateMatch.currency}
						onDiscard={demo ? undefined : handleDiscard}
						onKeepReviewing={() => {
							setDismissedDuplicateId(duplicateMatch.id);
							scrollToPhoto();
						}}
						isSaving={isSaving}
					/>
				)}

				{showNonPurchaseCue && (
					<NonPurchaseCue
						onDiscard={demo ? undefined : handleDiscard}
						onLeaveAsIs={() => {
							setDismissedNonPurchase(true);
							scrollToPhoto();
						}}
					/>
				)}

				{showAllNonFoodCue && (
					<NonFoodReceiptCue
						onDiscard={demo ? undefined : handleDiscard}
						onKeepReviewing={handleKeepReviewing}
					/>
				)}

				<div className="grid items-start gap-7 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
					<PinnedReceiptPhoto
						id="receipt-photo"
						previewUrl={previewUrl}
						filename={filename}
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
							dateStatus={summaryDateStatus(
								showDateCue || showSwapCue,
								yearCheck,
							)}
							totalsStatus={totals}
							totalPaidWarning={totals.kind === "gap"}
							dateCue={
								showSwapCue ? (
									<SwappedDateCue
										swap={dateSwap}
										canUseRead={checkTransactionYear(dateSwap.read).inRange}
										onConfirm={() => setSwapConfirmed(true)}
										onUseRead={() => {
											// Chosen over the swap, so the cue that would greet it
											// is already answered.
											setDismissedImplausibleDate(dateSwap.read);
											actions.setTransactionDate(dateSwap.read);
										}}
									/>
								) : showDateCue ? (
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

						<ReviewItemsPanel
							draft={draft}
							actions={actions}
							addedProducts={addedProducts}
							reconciliation={reconciliation}
							totals={totals}
							onTotalsReviewed={(reviewed) =>
								setDismissedGapKey(reviewed ? gapKey : null)
							}
							previewUrl={previewUrl}
						/>

						{demo ? (
							<DemoSaveBar />
						) : (
							<ReviewSaveBar
								headline={waiting}
								saveLabel="Save"
								saveDisabled={waiting !== null}
								isSaving={isSaving}
								onDiscard={handleDiscard}
								// A plain link: with edits made, the unsaved-changes guard
								// stops it and asks whether to keep them.
								laterHref="/to-review"
								onSaveAndNext={hasNext ? handleSaveAndNext : undefined}
								savingNext={savingNext}
							/>
						)}
					</div>
				</div>
			</form>

			{!demo && (
				<>
					{/* Outside the review `<form>` above — forms can't nest. */}
					<Form id={discardFormId} method="post" hidden>
						<input type="hidden" name="intent" value="discard" />
						<input type="hidden" name="token" value={token} />
						{discardOnMobile && <input type="hidden" name="mobile" value="1" />}
					</Form>
					<DiscardDialog
						open={discardOpen}
						storeName={draft.store.name}
						transactionDate={draft.transactionDate}
						totalPaidCents={draft.totalPaidCents}
						currency={draft.currency}
						itemCount={draft.items.length}
						previewUrl={previewUrl}
						onCancel={() => {
							setDiscardOpen(false);
							setUnconfirmedDismissed(true);
						}}
						formId={discardFormId}
						isSaving={isSaving}
						error={showDiscardUnconfirmed ? DISCARD_UNCONFIRMED_MESSAGE : null}
						errorTone="warning"
					/>
					<UnsavedChangesDialog
						{...unsavedChangesGuard}
						onLeave={() => {
							dropKeptEdits();
							unsavedChangesGuard.onLeave();
						}}
						onKeep={() => {
							const to = unsavedChangesGuard.destination;
							unsavedChangesGuard.onStay();
							keepForLater(to);
						}}
					/>
				</>
			)}
		</main>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Couldn't load this review"
			description="If you were saving this receipt, it may already be saved — check your receipts first. Otherwise, open it again from To review."
			to="/to-review"
			label="Back to To review"
		/>
	);
}
