import { type ReactNode, type Ref, useEffect, useRef } from "react";
import { Link } from "react-router";
import { SheetLink } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { CheckLine, EnvelopeLine } from "~/components/line-icons";
import { describeCount } from "~/lib/format";
import { reviewUrl } from "~/lib/review-url";
import type {
	FailedEmailRow,
	ReviewTicket,
	ScanningEmailRow,
	TicketStatus,
} from "~/lib/to-review-rows";

/**
 * A receipt that waits, on a paper ticket: where, when, how much, what was
 * bought, and whether there is anything to check. It opens the receipt, or is
 * ticked while some are being picked out.
 */
export function ReceiptTicket({
	ticket,
	isPicked,
	selection,
}: {
	ticket: ReviewTicket;
	/** The one that is open, or on its way. */
	isPicked: boolean;
	selection?: { isSelected: boolean; onToggle: () => void };
}) {
	const { token } = ticket;
	// On a wide screen the list keeps its own scroll, so the one that is open can
	// be out of its view: after Save went on to the next one, for example.
	const pegRef = useRef<HTMLLIElement>(null);
	useEffect(() => {
		if (isPicked) pegRef.current?.scrollIntoView({ block: "nearest" });
	}, [isPicked]);

	return (
		<Peg ref={pegRef} isPicked={isPicked || (selection?.isSelected ?? false)}>
			{selection ? (
				<button
					type="button"
					aria-pressed={selection.isSelected}
					onClick={selection.onToggle}
					className="ticket cursor-pointer"
				>
					<span aria-hidden className="ticket-tick">
						{selection.isSelected && <CheckLine className="size-4" />}
					</span>
					<TicketFace {...ticket} />
				</button>
			) : (
				<Link
					to={reviewUrl(token)}
					aria-current={isPicked ? "true" : undefined}
					className="ticket"
				>
					<TicketFace {...ticket} />
				</Link>
			)}
		</Peg>
	);
}

/** What is printed on it: the receipt in short, and its state at the foot. */
export function TicketFace({
	store,
	day,
	total,
	itemCount,
	emailedFrom,
	status,
	pictures,
	morePictures,
}: Omit<ReviewTicket, "token" | "transactionDate">) {
	return (
		<>
			<span className="font-semibold text-base leading-5 [overflow-wrap:anywhere]">
				{store}
			</span>
			<span className="ticket-day">
				{day}
				{emailedFrom !== null && (
					<>
						<EnvelopeLine className="ml-2 inline size-4 align-[-3px]" />
						<span className="sr-only">
							{emailedFrom ? `emailed from ${emailedFrom}` : "emailed"}
						</span>
					</>
				)}
			</span>
			<span className="printed mt-2 text-2xl leading-7 tracking-[-0.06em]">
				{total}
			</span>
			<span aria-hidden className="paper-rule my-3" />
			<Basket pictures={pictures} morePictures={morePictures} />
			<span className="sr-only">{describeCount(itemCount, "item")}</span>
			<TicketFoot status={status} />
		</>
	);
}

function Peg({
	ref,
	isPicked = false,
	children,
}: {
	ref?: Ref<HTMLLIElement>;
	isPicked?: boolean;
	children: ReactNode;
}) {
	return (
		<li ref={ref} className="peg" data-picked={isPicked || undefined}>
			<div className="hung">{children}</div>
		</li>
	);
}

function Basket({
	pictures,
	morePictures,
}: Pick<ReviewTicket, "pictures" | "morePictures">) {
	return (
		<span aria-hidden className="ticket-basket">
			{pictures.map((picture, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the receipt's own order, and two can be alike
				<FoodPicture key={index} name={picture} />
			))}
			{morePictures > 0 && (
				<span className="printed text-sm">{`+${morePictures}`}</span>
			)}
		</span>
	);
}

export function TicketFoot({
	status: { kind, label },
}: {
	status: TicketStatus;
}) {
	return (
		<span className="ticket-foot" data-look={kind === "look" || undefined}>
			{kind === "ready" && <CheckLine className="size-4 shrink-0" />}
			{kind === "look" && (
				<span aria-hidden className="bang">
					!
				</span>
			)}
			{label}
		</span>
	);
}

/** An email whose receipts are being read. There is nothing to do but wait. */
export function ReadingTicket({
	from,
	day,
	progress,
}: Pick<ScanningEmailRow, "from" | "day" | "progress">) {
	return (
		<Peg>
			<div className="ticket">
				<Sender from={from} day={day} />
				<TicketLines count={5} look="reading" />
				<span className="ticket-foot">{progress ?? "Reading…"}</span>
			</div>
		</Peg>
	);
}

/** An email that nothing, or not everything, could be read from. */
export function FailedTicket({
	email: { from, day, label },
	sheet,
}: {
	email: FailedEmailRow;
	/** The sheet that says why (`EmailSheet`). */
	sheet: string;
}) {
	return (
		<Peg>
			<SheetLink sheet={sheet} className="ticket">
				<Sender from={from} day={day} />
				<TicketLines count={3} look="smudged" />
				<TicketFoot status={{ kind: "look", label }} />
			</SheetLink>
		</Peg>
	);
}

/** Where a long address may break first, before it breaks just anywhere. */
const withBreaks = (address: string): string =>
	address.replace(/(?=[@.])/g, "\u200b");

function Sender({ from, day }: { from: string; day: string }) {
	return (
		<>
			<span className="line-clamp-3 font-semibold text-base leading-5 [overflow-wrap:anywhere]">
				{withBreaks(from)}
			</span>
			<span className="ticket-day">
				{day}
				<EnvelopeLine className="ml-2 inline size-4 align-[-3px]" />
				<span className="sr-only">emailed</span>
			</span>
		</>
	);
}

export function TicketLines({
	count,
	look,
}: {
	count: number;
	look: "reading" | "smudged" | "blank";
}) {
	return (
		<span
			aria-hidden
			className="ticket-lines"
			data-reading={look === "reading" || undefined}
			data-smudged={look === "smudged" || undefined}
		>
			{Array.from({ length: count }, (_, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: lines of a drawing, all alike
				<i key={index} />
			))}
		</span>
	);
}
