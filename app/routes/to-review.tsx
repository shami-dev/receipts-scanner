import { useState } from "react";
import {
	data,
	type ShouldRevalidateFunctionArgs,
	useFetcher,
	useLocation,
	useNavigation,
	useOutlet,
} from "react-router";
import { CheckLine, EnvelopeLine, PlusLine } from "~/components/line-icons";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { useShellActions } from "~/components/shell/shell-actions";
import { DiscardSelectedDialog } from "~/components/to-review/discard-selected-dialog";
import { FailedEmail } from "~/components/to-review/failed-email";
import { Spike } from "~/components/to-review/spike";
import { ReadingTicket, ReceiptTicket } from "~/components/to-review/tickets";
import { FlashToast, UndoFailedToast } from "~/components/ui/flash-toast";
import { Toast } from "~/components/ui/toast";
import { useIsDemo } from "~/hooks/use-is-demo";
import { useRefreshWhileScanning } from "~/hooks/use-refresh-while-scanning";
import { type Undo, useUndo } from "~/hooks/use-undo";
import { onlyHashChanges, pagePathname } from "~/lib/app-shell";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { describeError } from "~/lib/describe-error";
import { readInboundEmailEnv, selfOrigin } from "~/lib/env.server";
import { readFlash } from "~/lib/flash.server";
import { readFormData, readIds } from "~/lib/form-data.server";
import { describeCount, formatDate } from "~/lib/format";
import {
	dismissInboundEmail,
	dismissInboundEmails,
	listFailedInboundEmails,
	listScanningInboundEmails,
	resendEmailSource,
	retryInboundEmail,
	startNextRunAt,
} from "~/lib/inbound-email.server";
import { listPendingReceipts } from "~/lib/pending-receipt.server";
import { countReceipts } from "~/lib/receipts.server";
import {
	openingDraft,
	openReviews,
	reviewFacts,
} from "~/lib/review-opening.server";
import {
	discardReviews,
	purgeLater,
	saveReadyReviews,
} from "~/lib/review-outcome.server";
import {
	mapInboundEmailToFailedRow,
	mapInboundEmailToScanningRow,
	type ReviewTicket,
	reviewTickets,
} from "~/lib/to-review-rows";

import type { Route } from "./+types/to-review";

const LIST = "/to-review";
const OPEN_RECEIPT = "/to-review/receipt";

/** What an action did, by the ids it did it to where that can be undone. */
type Outcome =
	| { saved: string[]; heldBack: number }
	| { discarded: string[] }
	| { ok: true };

/** The other one: something went wrong, and nothing was changed. */
function actionError(status: number) {
	return data({ failed: true as const }, { status });
}

/**
 * This month's receipts, for the page with nothing waiting. Null when there are
 * none from any month.
 */
async function savedThisMonth(userId: string) {
	const now = new Date();
	const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
	const [count, countEver] = await Promise.all([
		countReceipts(userId, start),
		countReceipts(userId),
	]);
	const month = formatDate(start, "en-GB", { month: "long", timeZone: "UTC" });
	return countEver > 0 ? { count, month } : null;
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const isDemo = isDemoUser(user);
	const [entries, failedEmails, scanningEmails, flash] = await Promise.all([
		listPendingReceipts(user.id),
		listFailedInboundEmails(user.id, { request }),
		// One query with the line above, cached per request.
		listScanningInboundEmails(user.id, { request }),
		// The open receipt reads its own: this page is behind it then.
		pagePathname(request.url) === LIST ? readFlash(request) : null,
	]);
	const opened = await openReviews(entries, user.id);
	const isEmpty = entries.length + failedEmails.length === 0;
	// What was discarded a while ago, had the server been stopped in between.
	if (!isDemo) purgeLater(user.id);

	return data(
		{
			tickets: reviewTickets(
				opened.map(({ entry, review }) => ({
					entry,
					draft: openingDraft(review),
					facts: reviewFacts(review),
				})),
			),
			failedEmails: failedEmails.map((email) =>
				mapInboundEmailToFailedRow(email),
			),
			scanningEmails: scanningEmails.map((email) =>
				mapInboundEmailToScanningRow(email),
			),
			// It reads the email back from Resend, so it needs the same config
			// that received it.
			canRetry: !isDemo && readInboundEmailEnv() !== null,
			saved: isEmpty ? await savedThisMonth(user.id) : null,
			toast: flash?.toast ?? null,
		},
		{ headers: flash?.headers },
	);
}

/**
 * Opening a receipt changes nothing about the list it was picked from, and
 * reading that anew would only hold the receipt up.
 */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs): boolean {
	const { currentUrl, nextUrl, formMethod } = args;
	const isOpening =
		formMethod === undefined &&
		nextUrl.pathname === OPEN_RECEIPT &&
		(currentUrl.pathname !== nextUrl.pathname ||
			currentUrl.search !== nextUrl.search);
	return !isOpening && !onlyHashChanges(args) && args.defaultShouldRevalidate;
}

export function meta({ loaderData }: Route.MetaArgs) {
	const count =
		(loaderData?.tickets.length ?? 0) + (loaderData?.failedEmails.length ?? 0);
	return [
		{
			title:
				count > 0
					? `To review (${count}) · Receipts Scanner`
					: "To review · Receipts Scanner",
		},
	];
}

export async function action({
	request,
	context,
}: Route.ActionArgs): Promise<Outcome | ReturnType<typeof actionError>> {
	const user = context.get(userContext);
	if (request.method !== "POST") return actionError(405);

	const formData = await readFormData(request);
	switch (formData.get("intent")) {
		case "saveReady": {
			const tokens = readIds(formData, "token");
			if (!tokens) return actionError(400);
			const saved = await saveReadyReviews(tokens, user.id);
			return { saved, heldBack: tokens.length - saved.length };
		}
		case "discardSelected": {
			const tokens = readIds(formData, "token");
			if (!tokens) return actionError(400);
			return { discarded: await discardReviews(tokens, user.id) };
		}
		case "dismissAllEmails": {
			const emailIds = readIds(formData, "emailId");
			if (!emailIds) return actionError(400);
			await dismissInboundEmails(emailIds, user.id);
			return { ok: true };
		}
		case "dismissEmail": {
			const emailId = formData.get("emailId");
			if (typeof emailId !== "string") return actionError(400);
			await dismissInboundEmail(emailId, user.id);
			return { ok: true };
		}
		case "retryEmail": {
			const emailId = formData.get("emailId");
			if (typeof emailId !== "string") return actionError(400);
			const config = readInboundEmailEnv();
			if (!config) return actionError(404);
			// Awaited, like an upload waits on its scan: the ticket shows it being
			// read until the new receipts can be shown. A retry already running
			// elsewhere claims nothing here and is left to finish.
			try {
				await retryInboundEmail(
					emailId,
					user.id,
					resendEmailSource(config.RESEND_API_KEY),
					startNextRunAt(selfOrigin(request)),
				);
			} catch (error) {
				// Only the claim can throw, as the run itself records its own
				// failures, so nothing was changed.
				console.error(`Couldn't retry inbound email: ${describeError(error)}`);
				return actionError(500);
			}
			return { ok: true };
		}
		default:
			return actionError(400);
	}
}

/**
 * A request that got no answer, say with the phone offline, is one to try again
 * and not a page that failed. The status keeps the router from loading the page
 * again, which would fail too. Asking twice is safe for all of these.
 */
export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	try {
		return await serverAction();
	} catch (error) {
		if (request.signal.aborted || !(error instanceof Error)) throw error;
		return data({ failed: true as const }, { status: 503 });
	}
}

const BUTTON = "btn h-12 gap-2 rounded-key font-semibold text-base";
const PLAIN = `${BUTTON} border-rule bg-card text-ink shadow-none`;
const QUIET = `${BUTTON} btn-ghost font-medium text-ink`;

/**
 * Receipts that wait, hung from a rail like the orders in a kitchen. Picking
 * one opens it over this page on a phone, and beside it from 1000px.
 */
export default function ToReview({ loaderData }: Route.ComponentProps) {
	const { tickets, failedEmails, scanningEmails, canRetry, saved, toast } =
		loaderData;
	const openReceipt = useOutlet();
	const isOpen = openReceipt !== null;
	const isDemo = useIsDemo();
	const pickedToken = usePickedToken();
	const { forwardByEmail } = useShellActions();
	const batches = useBatches();
	useRefreshWhileScanning(scanningEmails.length > 0 && !isOpen);

	/** The receipts picked out to discard, or null while none are being picked. */
	const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
	const isSelecting = selected !== null && !isOpen;
	const isEmpty = tickets.length + failedEmails.length === 0;
	const isBare = isEmpty && scanningEmails.length === 0;
	const Heading = isOpen ? "h2" : "h1";

	const toggle = (token: string) => {
		const next = new Set(selected);
		if (!next.delete(token)) next.add(token);
		setSelected(next);
	};

	return (
		<div
			className="review-page -mx-3 -my-4 sm:-mx-4"
			data-open={isOpen || undefined}
		>
			<FlashToast toast={toast} />
			<BatchToasts {...batches} />
			<section className="queue" aria-labelledby="to-review-title">
				<div className="mb-4 flex items-baseline justify-between gap-4 px-1">
					<Heading
						id="to-review-title"
						className="font-semibold text-2xl text-ink leading-9 tracking-tight"
					>
						To review
					</Heading>
					{tickets.length > 0 && (
						<p className="font-medium">
							{describeCount(tickets.length, "receipt")}
						</p>
					)}
				</div>
				{!isBare && (
					<ul className="rail">
						{scanningEmails.map((email) => (
							<ReadingTicket key={email.id} {...email} />
						))}
						{failedEmails.map((email) => (
							<FailedEmail
								key={email.id}
								email={email}
								canRetry={canRetry}
								canDismiss={!isDemo}
							/>
						))}
						{tickets.map((ticket) => (
							<ReceiptTicket
								key={ticket.token}
								ticket={ticket}
								isPicked={ticket.token === pickedToken}
								selection={
									isSelecting
										? {
												isSelected: selected.has(ticket.token),
												onToggle: () => toggle(ticket.token),
											}
										: undefined
								}
							/>
						))}
					</ul>
				)}
				{isEmpty && <Empty saved={saved} />}

				{/* Not beside an open receipt, which could be one of them and have
				 * changes in it. */}
				{!isOpen && !isDemo && (
					<ListActions
						tickets={tickets}
						failedEmails={failedEmails.map(({ id }) => id)}
						batches={batches}
						selected={selected}
						onSelect={setSelected}
					/>
				)}
				{!isEmpty && !isSelecting && forwardByEmail && (
					<button
						type="button"
						onClick={forwardByEmail}
						className={`${QUIET} mt-2 w-full cursor-pointer`}
					>
						<EnvelopeLine className="size-6" />
						Forward by email
					</button>
				)}
			</section>
			{openReceipt}
		</div>
	);
}

/** The receipt that is open, or on its way: a phone can take a moment. */
function usePickedToken(): string | null {
	const location = useLocation();
	const navigation = useNavigation();
	const { pathname, search } = navigation.location ?? location;
	return pathname === OPEN_RECEIPT
		? new URLSearchParams(search).get("token")
		: null;
}

/** What can be done with several at once. */
function ListActions({
	tickets,
	failedEmails,
	batches: { saving, discarding, dismissing },
	selected,
	onSelect,
}: {
	tickets: ReviewTicket[];
	failedEmails: string[];
	batches: Batches;
	selected: ReadonlySet<string> | null;
	onSelect: (selected: ReadonlySet<string> | null) => void;
}) {
	const [isAsking, setIsAsking] = useState(false);
	const isBusy = saving.isSending || discarding.isSending;

	const tokens = tickets.map(({ token }) => token);
	const ready = tickets.flatMap(({ token, status }) =>
		status.kind === "ready" ? token : [],
	);
	// Only what is still here: another tab may have saved some.
	const picked = selected ? tokens.filter((token) => selected.has(token)) : [];
	const discard = () => {
		setIsAsking(false);
		onSelect(null);
		discarding.send(picked);
	};

	return (
		<>
			{isAsking && (
				<DiscardSelectedDialog
					count={picked.length}
					onCancel={() => setIsAsking(false)}
					onDiscard={discard}
				/>
			)}
			{selected ? (
				<div className="queue-bar">
					<button
						type="button"
						className={`${PLAIN} cursor-pointer`}
						onClick={() => onSelect(null)}
					>
						Cancel
					</button>
					<button
						type="button"
						disabled={picked.length === 0}
						className={`${BUTTON} grow border-0 bg-danger text-white wide:grow-0 cursor-pointer`}
						// One can be undone, so it needs no question. Neither do more,
						// but a slip there costs more to put right.
						onClick={() => (picked.length > 1 ? setIsAsking(true) : discard())}
					>
						{picked.length > 0
							? `Discard ${describeCount(picked.length, "receipt")}`
							: "Pick the ones to discard"}
					</button>
				</div>
			) : (
				<div className="mt-6 grid gap-2">
					{ready.length > 1 && (
						<button
							type="button"
							disabled={isBusy}
							className={`${PLAIN} cursor-pointer`}
							onClick={() => saving.send(ready)}
						>
							<CheckLine className="size-5" />
							{saving.isSending
								? `Saving ${describeCount(ready.length, "receipt")}…`
								: `Save the ${ready.length} that match`}
						</button>
					)}
					{tickets.length > 1 && (
						<button
							type="button"
							disabled={isBusy}
							className={`${QUIET} cursor-pointer`}
							onClick={() => onSelect(new Set())}
						>
							{discarding.isSending ? "Discarding…" : "Discard several"}
						</button>
					)}
					{failedEmails.length > 1 && (
						<button
							type="button"
							disabled={dismissing.isSending}
							className={`${QUIET} cursor-pointer`}
							onClick={() => dismissing.send(failedEmails)}
						>
							{dismissing.isSending
								? "Dismissing…"
								: `Dismiss ${failedEmails.length} emails`}
						</button>
					)}
				</div>
			)}
		</>
	);
}

/** One thing asked for several at once, and its answer until that is closed. */
function useBatch(intent: string, field: string) {
	const fetcher = useFetcher<typeof action>();
	const [asked, setAsked] = useState<readonly string[] | null>(null);
	const send = (ids: readonly string[]) => {
		setAsked(ids);
		const form = new FormData();
		form.set("intent", intent);
		for (const id of ids) form.append(field, id);
		fetcher.submit(form, { method: "post", action: LIST });
	};
	const isSending = fetcher.state !== "idle";
	return {
		send,
		isSending,
		answer: isSending || asked === null ? undefined : fetcher.data,
		tryAgain: () => asked && send(asked),
		dismiss: () => setAsked(null),
	};
}

type Batch = ReturnType<typeof useBatch>;

const useBatches = () => ({
	saving: useBatch("saveReady", "token"),
	discarding: useBatch("discardSelected", "token"),
	dismissing: useBatch("dismissAllEmails", "emailId"),
	undoing: useUndo(),
});

type Batches = ReturnType<typeof useBatches>;

/**
 * How it went. Apart from the buttons, to still be there, Undo included, when a
 * receipt is opened right after.
 */
function BatchToasts({
	saving,
	discarding,
	dismissing,
	undoing: { undo, failed },
}: Batches) {
	const discarded =
		discarding.answer && "discarded" in discarding.answer
			? discarding.answer.discarded
			: [];
	return (
		<>
			{failed && <UndoFailedToast failed={failed} />}
			{saving.answer && "saved" in saving.answer && (
				<SavedToast
					{...saving.answer}
					onUndo={undo}
					onDismiss={saving.dismiss}
				/>
			)}
			{discarded.length > 0 && (
				<Toast
					tone="neutral"
					picture="binned"
					title={
						discarded.length === 1
							? "Receipt discarded"
							: `${discarded.length} receipts discarded`
					}
					text={
						discarded.length === 1
							? "Nothing from it was saved."
							: "Nothing from them was saved."
					}
					action={undoAction(undo, discarded)}
					onDismiss={discarding.dismiss}
				/>
			)}
			<BatchFailed
				batch={saving}
				title="Couldn't save the receipts"
				text="Any that weren't saved are still here."
			/>
			<BatchFailed
				batch={discarding}
				title="Couldn't discard the receipts"
				text="Any that weren't discarded are still here."
			/>
			<BatchFailed
				batch={dismissing}
				title="Couldn't dismiss those emails"
				text="Check your connection."
			/>
		</>
	);
}

const undoAction = (undo: Undo["undo"], tokens: readonly string[]) => ({
	label: "Undo",
	onClick: () => undo({ reviews: tokens }),
});

function SavedToast({
	saved,
	heldBack,
	onUndo,
	onDismiss,
}: {
	saved: string[];
	/** How many turned out to need a look after all. */
	heldBack: number;
	onUndo: Undo["undo"];
	onDismiss: () => void;
}) {
	const { length } = saved;
	if (length === 0) {
		return (
			<Toast
				tone="warning"
				picture="unsure"
				title="Nothing was saved"
				text="These receipts need a look first."
				onDismiss={onDismiss}
			/>
		);
	}
	const counts =
		length === 1
			? "It counts towards your spending."
			: "They count towards your spending.";
	return (
		<Toast
			tone="success"
			picture="saved"
			title={length === 1 ? "Receipt saved" : `${length} receipts saved`}
			text={
				heldBack > 0
					? `${heldBack} more ${heldBack === 1 ? "needs" : "need"} a look first.`
					: counts
			}
			action={undoAction(onUndo, saved)}
			onDismiss={onDismiss}
		/>
	);
}

function BatchFailed({
	batch: { answer, tryAgain, dismiss },
	title,
	text,
}: {
	batch: Batch;
	title: string;
	text: string;
}) {
	if (!answer || !("failed" in answer)) return null;
	return (
		<Toast
			tone="error"
			picture="torn"
			title={title}
			text={text}
			action={{ label: "Try again", onClick: tryAgain }}
			onDismiss={dismiss}
		/>
	);
}

/** Nothing waits: the spike with this month's receipts, and how to add more. */
function Empty({
	saved,
}: {
	/** Null for someone without any receipts yet. */
	saved: { count: number; month: string } | null;
}) {
	const { addReceipts, forwardByEmail } = useShellActions();
	return (
		<div className="mx-auto max-w-104 py-12 text-center">
			<Spike receipts={saved?.count ?? 0} />
			<h2 className="font-semibold text-ink text-xl">
				{saved ? "All caught up" : "Nothing here yet"}
			</h2>
			<p className="mx-auto mb-6 max-w-80 text-balance">{emptyText(saved)}</p>
			{addReceipts && (
				<button
					type="button"
					onClick={addReceipts}
					className={`${BUTTON} btn-primary btn-block`}
				>
					<PlusLine className="size-5" />
					Add receipts
				</button>
			)}
			{forwardByEmail && (
				<button
					type="button"
					onClick={forwardByEmail}
					className={`${QUIET} btn-block mt-2`}
				>
					Forward by email
				</button>
			)}
		</div>
	);
}

function emptyText(saved: { count: number; month: string } | null): string {
	if (!saved) {
		return "Receipts you scan or forward wait here until you check them.";
	}
	return saved.count > 0
		? `${describeCount(saved.count, "receipt")} saved from ${saved.month}`
		: `No receipts from ${saved.month} yet`;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Couldn't load your receipts to review"
			description="Check your connection and try again."
			to="/to-review"
			label="Try again"
		/>
	);
}
