import type { ReactNode } from "react";
import type { ReviewAnswers } from "~/components/review/use-answers";
import type { ReceiptDraftActions } from "~/hooks/use-receipt-draft";
import { formatCurrency, formatReceiptDate } from "~/lib/format";
import { itemRow } from "~/lib/item-row";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import { dateRemark, numericDate } from "~/lib/review-date-plausibility";
import type { ReceiptQuestion } from "~/lib/review-questions";
import { gapLabel } from "~/lib/to-review-rows";

/**
 * A question about the receipt as a whole, under its head, answered with one
 * tap. Amber, as everything to have a look at; red when the receipt can't be
 * saved like this.
 */
export function SlipNote({
	question,
	draft,
	actions,
	answer,
	isBusy,
	onDiscard,
	onTypeDate,
	onAddItem,
}: {
	question: ReceiptQuestion;
	draft: ReceiptDraft;
	actions: ReceiptDraftActions;
	answer: ReviewAnswers["answer"];
	/** Something is being sent, so it can't be discarded as well. */
	isBusy: boolean;
	/** Left out in the demo, where nothing can be discarded. */
	onDiscard?: () => void;
	/** Opens the head's fields at the date. */
	onTypeDate: () => void;
	onAddItem: () => void;
}) {
	const { currency } = draft;
	const settle = () => answer(question.key);
	const discard = (label: string) =>
		onDiscard && (
			<Pick isDisabled={isBusy} onPick={onDiscard}>
				{label}
			</Pick>
		);
	const typeDate = <Pick onPick={onTypeDate}>Type the date</Pick>;

	switch (question.kind) {
		case "duplicate":
			return (
				<Note
					title="Already saved?"
					text={`Same store, date and total as your receipt from ${formatReceiptDate(
						question.twin.transactionDate,
						{ weekday: undefined, month: "long" },
					)}.`}
				>
					{discard("Discard this one")}
					<Pick onPick={settle}>Keep both</Pick>
				</Note>
			);
		case "not-a-purchase":
			return (
				<Note
					title="Is this a shopping receipt?"
					text="It doesn't look like one."
				>
					{discard("Discard")}
					<Pick onPick={settle}>Keep it</Pick>
				</Note>
			);
		case "no-food":
			return (
				<Note
					title="No food or drink here"
					text="Save it if you want to count the money."
				>
					{discard("Discard")}
					<Pick onPick={settle}>Keep it</Pick>
				</Note>
			);
		case "date-swapped": {
			const { read } = question;
			return (
				<Note
					title={`Is it from ${numericDate(draft.transactionDate)}?`}
					text={
						read === null
							? "The day and the year were easy to mix up."
							: `It could also be ${numericDate(read)}.`
					}
				>
					<Pick onPick={settle}>Yes</Pick>
					{read === null ? (
						typeDate
					) : (
						<Pick
							onPick={() => {
								// Picked over the likelier one, so it isn't asked about again.
								answer(`date:${read}`);
								actions.setTransactionDate(read);
							}}
						>
							{`No, ${numericDate(read)}`}
						</Pick>
					)}
				</Note>
			);
		}
		case "date": {
			const { suggestion, refused } = question;
			const suggested = suggestion !== null && (
				<Pick onPick={() => actions.setTransactionDate(suggestion)}>
					{numericDate(suggestion)}
				</Pick>
			);
			return (
				<Note
					isRefused={refused !== null}
					title={refused ? "This date can't be saved" : "Is this date right?"}
					text={dateRemark(draft.transactionDate)}
				>
					{!refused && <Pick onPick={settle}>It's right</Pick>}
					{suggested || typeDate}
				</Note>
			);
		}
		case "total": {
			const { gapCents, suspectId } = question;
			const title = gapLabel(gapCents, currency);
			const suspect = draft.items.find(({ id }) => id === suspectId);
			if (suspect) {
				return (
					<Note
						title={title}
						text={`Exactly the price of ${itemRow(suspect).name}. Did you pay for it?`}
					>
						<Pick onPick={() => actions.removeItem(suspect.id)}>
							No, remove it
						</Pick>
						<Pick onPick={settle}>Yes, keep it</Pick>
					</Note>
				);
			}
			const items = draft.totalPaidCents - gapCents;
			return (
				<Note
					title={title}
					text={`The items come to ${formatCurrency(items, currency)}, the receipt says ${formatCurrency(draft.totalPaidCents, currency)}.`}
				>
					{gapCents > 0 && <Pick onPick={onAddItem}>Add an item</Pick>}
					<Pick onPick={settle}>Leave it</Pick>
				</Note>
			);
		}
	}
}

export function Note({
	title,
	text,
	isRefused = false,
	children,
}: {
	title: string;
	text: string;
	isRefused?: boolean;
	children: ReactNode;
}) {
	return (
		<section
			className="slip-row mt-2 p-3 text-pretty text-base leading-5"
			data-tone={isRefused ? "stop" : "look"}
		>
			<h2 className="font-semibold text-[1.0625rem] leading-6">{title}</h2>
			<p>{text}</p>
			<div className="mt-3 flex flex-wrap gap-2">{children}</div>
		</section>
	);
}

/**
 * An answer. White on the amber, so it is plain what can be tapped.
 *
 * It goes away with its question. Whoever answered with a keyboard or a screen
 * reader then goes on from the row it was asked in, and not from the top of the
 * page.
 */
export function Pick({
	isDisabled = false,
	onPick,
	children,
}: {
	isDisabled?: boolean;
	onPick: () => void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			disabled={isDisabled}
			onClick={({ currentTarget }) => {
				const face = currentTarget
					.closest("[data-line]")
					?.querySelector<HTMLElement>("[data-face]");
				onPick();
				requestAnimationFrame(() => {
					const isFocusLost =
						!currentTarget.isConnected &&
						document.activeElement === document.body;
					if (isFocusLost) face?.focus({ preventScroll: true });
				});
			}}
			className="slip-pick min-h-11 cursor-pointer rounded-key bg-card px-3 text-left font-semibold text-base text-ink leading-5 disabled:opacity-50"
		>
			{children}
		</button>
	);
}
