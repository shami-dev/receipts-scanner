import { type ReactNode, useMemo, useState } from "react";
import {
	data,
	Link,
	redirect,
	type ShouldRevalidateFunctionArgs,
	useNavigation,
	useSubmit,
} from "react-router";
import { BackLine, BinLine } from "~/components/line-icons";
import { OpenReceipt } from "~/components/review/open-receipt";
import { OpenReceiptBar } from "~/components/review/open-receipt-bar";
import { UnsavedChangesDialog } from "~/components/review/unsaved-changes-dialog";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { FlashToast } from "~/components/ui/flash-toast";
import { Toast } from "~/components/ui/toast";
import { useIsDemo } from "~/hooks/use-is-demo";
import { useKeptDraft } from "~/hooks/use-kept-draft";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { useUnsavedChangesGuard } from "~/hooks/use-unsaved-changes-guard";
import { onlyHashChanges } from "~/lib/app-shell";
import { userContext } from "~/lib/context";
import { describeError } from "~/lib/describe-error";
import {
	type FlashToast as FlashToastData,
	readFlash,
	redirectWithToast,
} from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";
import { LATER_FALLBACK, laterDestination } from "~/lib/later-destination";
import {
	getPendingReceipt,
	listPendingReceiptIds,
	savePendingReceiptDraft,
} from "~/lib/pending-receipt.server";
import {
	createReceiptDraft,
	draftMatchesExtraction,
	draftsMatch,
	toExtractedReceipt,
} from "~/lib/receipt-draft";
import { parseReceiptDraftJson } from "~/lib/receipt-draft-schema";
import { validateDraft } from "~/lib/receipt-draft-validation";
import { isWritableReceiptEdit } from "~/lib/receipt-write-validation";
import {
	findPossibleDuplicateReceipt,
	listAddedProductNames,
	type PossibleDuplicateReceipt,
} from "~/lib/receipts.server";
import {
	checkTransactionYear,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import {
	duplicateCriteria,
	openReview,
	reviewFacts,
} from "~/lib/review-opening.server";
import { discardReviews, saveReview } from "~/lib/review-outcome.server";
import { nextInQueue } from "~/lib/review-queue";
import { reviewUrl } from "~/lib/review-url";
import { displayStoreName } from "~/lib/store-name";

import type { Route } from "./+types/to-review.receipt";

/** One non-redirect action outcome: the request failed, nothing was written. */
function actionError(status: number, message: string | null = null) {
	return data({ failed: true as const, message }, { status });
}

/**
 * The other one: the save was held back because the receipt looks like one
 * already in the library. Nothing is written. The page asks about it, and sends
 * the twin's id along once the user wants both.
 */
function duplicateHold(match: PossibleDuplicateReceipt) {
	return data({ duplicate: match });
}

const LATER_TOAST = {
	tone: "neutral",
	picture: "later",
	title: "Changes kept",
	text: "This receipt waits in To review.",
} as const;

/** How a review was finished, which the toast wherever it goes next says. */
type ReviewOutcome = "saved" | "discarded";

/**
 * Landing on the next review gets its own words: a different receipt filling
 * the same form is otherwise easy to mistake for a discard that did nothing.
 */
const OUTCOME_TOAST: Record<
	ReviewOutcome,
	Omit<FlashToastData, "id" | "action"> & { atNext: string }
> = {
	saved: {
		tone: "success",
		picture: "saved",
		title: "Receipt saved",
		text: "It counts towards your spending.",
		atNext: "Here's the next one.",
	},
	// Not a win, just a thing that happened, hence the quiet tone.
	discarded: {
		tone: "neutral",
		picture: "binned",
		title: "Receipt discarded",
		text: "Nothing from it was saved.",
		atNext: "Here's the next one.",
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
 * On to the next receipt waiting, in the order `/to-review` lists them, and
 * back to that page after the last. The toast can undo what just happened.
 *
 * `queueBefore` is the queue's ids as they were before the finished review left
 * it: its place there is what "next" is relative to.
 */
function afterReview(
	queueBefore: readonly string[],
	finishedToken: string,
	outcome: ReviewOutcome,
) {
	const next = nextInQueue(queueBefore, finishedToken);
	const { atNext, ...toast } = OUTCOME_TOAST[outcome];
	return redirectWithToast(next ? reviewUrl(next) : "/to-review", {
		...toast,
		text: next ? atNext : toast.text,
		action: { label: "Undo", undo: { review: finishedToken } },
	});
}

export function meta() {
	return [{ title: "Review · Receipts Scanner" }];
}

/** A sheet over the page is part of its address, and nothing to load for. */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs): boolean {
	return !onlyHashChanges(args) && args.defaultShouldRevalidate;
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);

	const token = new URL(request.url).searchParams.get("token");
	if (!token) return missingReview();
	const pending = await getPendingReceipt(token, user.id);
	if (!pending) return missingReview();

	// None of these depends on another, so they all run concurrently.
	const [review, queue, addedProducts, flash] = await Promise.all([
		openReview(pending, user.id),
		listPendingReceiptIds(user.id),
		listAddedProductNames(user.id),
		readFlash(request),
	]);
	return data(
		{
			token,
			place: `${Math.max(0, queue.indexOf(token)) + 1} of ${Math.max(1, queue.length)}`,
			addedProducts,
			// Cloudinary made the picture at upload time. Its name is known to the
			// server alone, so a component couldn't put this URL together.
			previewUrl: pending.previewUrl,
			extracted: review.extracted,
			parked: review.parked,
			facts: reviewFacts(review),
			toast: flash.toast,
		},
		{ headers: flash.headers },
	);
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = context.get(userContext);
	if (request.method !== "POST") return actionError(405);

	const formData = await readFormData(request);
	const token = formData.get("token");
	const intent = formData.get("intent");
	if (typeof token !== "string") return actionError(400);

	const pending = await getPendingReceipt(token, user.id);
	if (!pending) return missingReview();

	if (intent === "discard") {
		// Read first, while this review still has a place in it.
		const queue = await listPendingReceiptIds(user.id);
		const discarded = await discardReviews([token], user.id);
		return discarded.length > 0
			? afterReview(queue, token, "discarded")
			: missingReview();
	}

	const json = formData.get("draft");
	const draft = typeof json === "string" ? parseReceiptDraftJson(json) : null;
	if (!draft) return actionError(400);

	// "Later" with changes made, or "Keep changes" in the leave dialog: park the
	// form on the row and go where it was heading. Nothing is checked beyond its
	// shape, as an unfinished review is the point. Only To review says so: it is
	// where the receipt now waits, and most other pages show no toast at all.
	if (intent === "later") {
		try {
			await savePendingReceiptDraft(token, user.id, draft);
		} catch (error) {
			console.error(`Couldn't park a review: ${describeError(error)}`);
			return actionError(500);
		}
		const destination = laterDestination(formData.get("to"));
		return destination === LATER_FALLBACK
			? redirectWithToast(LATER_FALLBACK, LATER_TOAST)
			: redirect(destination);
	}

	if (intent !== "save") return actionError(400);
	// The page has checked all of this. It is checked again as nothing from the
	// browser is trusted: money must be whole cents, quantities finite, and each
	// item's category and subcategory a pair from the fixed list.
	const edited = toExtractedReceipt(draft);
	const problem = validateDraft(draft);
	if (problem || !isWritableReceiptEdit(edited)) {
		return actionError(400, problem);
	}
	// A year no receipt can have is a misread, and once saved it would be the
	// earliest receipt on record, which the dashboard's periods start from.
	const yearCheck = checkTransactionYear(edited.receipt.transactionDate);
	if (!yearCheck.inRange) {
		return actionError(400, transactionYearMessage(yearCheck));
	}

	// The page asked about a second copy already, but the draft may have been
	// edited since, or a receipt saved from another tab. The answer is for that
	// one receipt: an edit into a different match is asked about afresh.
	const duplicate = await findPossibleDuplicateReceipt(
		user.id,
		duplicateCriteria(edited),
	);
	if (duplicate && duplicate.id !== formData.get("acknowledgedDuplicateId")) {
		return duplicateHold(duplicate);
	}

	const queue = await listPendingReceiptIds(user.id);
	try {
		const isSaved = await saveReview(pending, user.id, edited, draft);
		return isSaved ? afterReview(queue, token, "saved") : missingReview();
	} catch (error) {
		console.error(`Couldn't save a review: ${describeError(error)}`);
		return actionError(500);
	}
}

/**
 * A Save or Discard whose answer never arrived. iOS Safari drops an in-flight
 * request when the user switches apps, and the server finishes it anyway.
 *
 * The browser can't tell a dropped connection from the server failing midway,
 * so any failure that isn't the server's own answer (a redirect or a thrown
 * `data()`, neither of which is an `Error`) becomes "result unknown" instead of
 * a claim about what was written. The router still loads the page again
 * afterwards: if it did go through, the loader no longer finds the receipt and
 * goes to To review.
 */
export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	try {
		return await serverAction();
	} catch (error) {
		// A navigation away aborts the request; the router drops its result.
		if (request.signal.aborted || !(error instanceof Error)) throw error;
		return { unconfirmed: true as const };
	}
}

/**
 * Going to the next receipt changes a search param without unmounting the
 * route, so React would keep the form of the last one. Keyed on the token, each
 * receipt starts afresh: the draft, the answers, the photo and what was sent.
 */
export default function ReviewReceipt({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	return (
		<ReviewForm
			key={loaderData.token}
			loaderData={loaderData}
			actionData={actionData}
		/>
	);
}

/** What was last sent, for the toast that says it failed to send it again. */
type Sent =
	| { intent: "save"; acknowledgedDuplicateId: string | null }
	| { intent: "discard" }
	| { intent: "later"; to: string | null };
type ReviewIntent = Sent["intent"];

function ReviewForm({
	loaderData,
	actionData,
}: Pick<Route.ComponentProps, "loaderData" | "actionData">) {
	const { token, place, previewUrl, extracted, parked, addedProducts, toast } =
		loaderData;
	const isDemo = useIsDemo();
	const { draft, actions } = useReceiptDraft(extracted, parked);
	const scanned = useMemo(() => createReceiptDraft(extracted), [extracted]);
	const submit = useSubmit();
	const navigation = useNavigation();
	const [sent, setSent] = useState<Sent | null>(null);
	const isSending =
		navigation.state !== "idle" && navigation.formMethod === "POST";

	// Measured from where the form started: a reopened parked review is clean
	// until it changes again.
	const isDirty = parked
		? !draftsMatch(draft, parked)
		: !draftMatchesExtraction(draft, extracted);
	// In the demo there is nowhere to keep the changes, so leaving just leaves.
	const guard = useUnsavedChangesGuard(isDirty && !isDemo);
	// The parked draft, not `extracted`: that one also moves when an item name
	// is learned on another receipt, which is no reason to lose edits.
	const basis = useMemo(() => JSON.stringify(parked), [parked]);
	const dropKeptEdits = useKeptDraft({
		id: `review:${token}`,
		basis,
		draft,
		isDirty,
		onRestore: actions.replaceDraft,
		enabled: !isDemo,
	});

	function send(next: Sent) {
		if (isDemo) return;
		const form = new FormData();
		form.set("token", token);
		form.set("intent", next.intent);
		if (next.intent !== "discard") form.set("draft", JSON.stringify(draft));
		if (next.intent === "save" && next.acknowledgedDuplicateId) {
			form.set("acknowledgedDuplicateId", next.acknowledgedDuplicateId);
		}
		if (next.intent === "later" && next.to) form.set("to", next.to);
		setSent(next);
		submit(form, { method: "post" });
	}

	const discard = () => send({ intent: "discard" });

	// The action's own find is the fresher one.
	const facts = useMemo(
		() =>
			actionData && "duplicate" in actionData
				? { ...loaderData.facts, duplicate: actionData.duplicate }
				: loaderData.facts,
		[actionData, loaderData.facts],
	);

	return (
		<>
			<OutcomeToast
				actionData={isSending ? undefined : actionData}
				sent={sent}
				onSendAgain={send}
			>
				{/* The review before this one just ended (`afterReview`). */}
				<FlashToast toast={toast} />
			</OutcomeToast>
			<OpenReceipt
				title={`Check the receipt from ${displayStoreName(draft.store.name.trim()) || "a store"}`}
				back={
					<ReviewHead
						place={place}
						isSending={isSending}
						onDiscard={isDemo ? undefined : discard}
					/>
				}
				draft={draft}
				actions={actions}
				scanned={scanned}
				facts={facts}
				addedProducts={addedProducts}
				previewUrl={previewUrl}
				isBusy={isSending}
				onSave={(acknowledgedDuplicateId) =>
					send({ intent: "save", acknowledgedDuplicateId })
				}
				onDiscard={isDemo ? undefined : discard}
				bar={(work) => (
					<OpenReceiptBar
						{...work}
						sending={isSending ? (sent?.intent ?? null) : null}
						isDemo={isDemo}
						onLater={
							isDirty && !isDemo
								? () => send({ intent: "later", to: null })
								: undefined
						}
						onDiscard={discard}
					/>
				)}
			/>
			{!isDemo && (
				<UnsavedChangesDialog
					{...guard}
					onLeave={() => {
						dropKeptEdits();
						guard.onLeave();
					}}
					onKeep={() => {
						const to = guard.destination;
						guard.onStay();
						send({ intent: "later", to });
					}}
				/>
			)}
		</>
	);
}

/** A phone's bar at the top: back to the list, and Discard, away from Save. */
function ReviewHead({
	place,
	isSending,
	onDiscard,
}: {
	/** Its place among the waiting ones: "1 of 4". */
	place: string;
	isSending: boolean;
	onDiscard?: () => void;
}) {
	return (
		<>
			<Link
				to="/to-review"
				className="press-ink flex h-12 items-center gap-1 rounded-key pr-3 pl-2 font-semibold text-base text-ink"
			>
				<BackLine className="size-5" />
				To review
			</Link>
			<p className="ml-auto font-medium font-mono text-base tracking-tight">
				{place}
			</p>
			{onDiscard && (
				<button
					type="button"
					aria-label="Discard this receipt"
					disabled={isSending}
					onClick={onDiscard}
					className="open-bar-discard press-ink grid size-12 cursor-pointer place-items-center rounded-key text-danger-ink disabled:opacity-50"
				>
					<BinLine className="size-6" />
				</button>
			)}
		</>
	);
}

/**
 * What became of the last thing sent, when that isn't another page. Each answer
 * shows once, and the next attempt clears it.
 */
function OutcomeToast({
	actionData,
	sent,
	onSendAgain,
	children,
}: {
	actionData: Route.ComponentProps["actionData"];
	sent: Sent | null;
	onSendAgain: (sent: Sent) => void;
	/** What shows when there is nothing to say here. */
	children: ReactNode;
}) {
	const [dismissed, setDismissed] = useState<unknown>(null);
	const onDismiss = () => setDismissed(actionData);
	if (!actionData || !sent || actionData === dismissed) return children;
	const sendAgain = () => onSendAgain(sent);

	if ("failed" in actionData) {
		const { message } = actionData;
		return (
			<Toast
				tone="error"
				picture="torn"
				title={FAILED_TITLE[sent.intent]}
				text={message ? `${message}.` : "Nothing was changed."}
				action={
					message ? undefined : { label: "Try again", onClick: sendAgain }
				}
				onDismiss={onDismiss}
			/>
		);
	}
	if (!("unconfirmed" in actionData)) return children;
	return (
		<Toast
			tone="warning"
			picture="unsure"
			{...UNCONFIRMED[sent.intent]}
			action={
				sent.intent === "save"
					? { label: "Check receipts", to: "/receipts" }
					: { label: AGAIN[sent.intent], onClick: sendAgain }
			}
			onDismiss={onDismiss}
		/>
	);
}

const FAILED_TITLE: Record<ReviewIntent, string> = {
	save: "Couldn't save the receipt",
	discard: "Couldn't discard the receipt",
	later: "Couldn't keep your changes",
};

/** Discarding or keeping twice does no harm. Saving twice might. */
const UNCONFIRMED: Record<ReviewIntent, { title: string; text: string }> = {
	save: {
		title: "Was the receipt saved?",
		text: "We couldn't confirm it. Check before you save it again.",
	},
	discard: {
		title: "Was the receipt discarded?",
		text: "We couldn't confirm it. Discarding it again is safe.",
	},
	later: {
		title: "Were your changes kept?",
		text: "We couldn't confirm it. Keeping them again is safe.",
	},
};
const AGAIN = { discard: "Discard again", later: "Keep again" } as const;

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<div className="desk p-6">
			<RouteErrorBoundary
				error={error}
				title="Couldn't load this review"
				description="If you were saving this receipt, it may already be saved — check your receipts first. Otherwise, open it again from To review."
				to="/to-review"
				label="Back to To review"
				isPane
			/>
		</div>
	);
}
