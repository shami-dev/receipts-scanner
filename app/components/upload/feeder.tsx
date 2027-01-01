import { Link } from "react-router";
import { SheetLink, useShowSheet } from "~/components/dashboard/sheet-link";
import {
	TicketFace,
	TicketFoot,
	TicketLines,
} from "~/components/to-review/tickets";
import { PhotoSnap } from "~/components/upload/snap";
import { formatCurrency } from "~/lib/format";
import { reviewUrl } from "~/lib/review-url";
import { ticketDay } from "~/lib/to-review-rows";
import type { Photo, PhotoStage } from "~/lib/upload-queue";
import { stageLabel } from "~/lib/upload-words";

/**
 * One photo and its receipt: the photo sinks into the bar from above while it
 * is read, and the receipt comes out below.
 */
export function Feeder({ photo }: { photo: Photo }) {
	const { id, stage } = photo;
	const showSheet = useShowSheet();
	return (
		<li className="feeder" data-stage={stage.kind}>
			<div className="feed">
				{(photo.file || photo.isPdf) && (
					// The ticket below opens the same, for a keyboard or a screen reader.
					<button
						type="button"
						tabIndex={-1}
						aria-hidden
						className="cursor-pointer"
						onClick={() => showSheet(id)}
					>
						<PhotoSnap photo={photo} />
					</button>
				)}
			</div>
			<div className="outlet">
				{/* A new piece of paper, which comes out anew, once it is known. */}
				<div key={isPrinted(stage) ? "printed" : "blank"} className="printout">
					{stage.kind === "ready" && !stage.wasWaiting ? (
						<Link
							to={reviewUrl(stage.ticket.token)}
							prefetch="intent"
							className="ticket"
						>
							<TicketFace {...stage.ticket} />
						</Link>
					) : (
						<SheetLink sheet={id} className="ticket">
							<PendingFace photo={photo} />
						</SheetLink>
					)}
				</div>
			</div>
		</li>
	);
}

const isPrinted = ({ kind }: PhotoStage) => kind === "ready" || kind === "twin";

const NEEDS_A_LOOK: readonly PhotoStage["kind"][] = [
	"ready",
	"twin",
	"failed",
	"lost",
];

/** What a ticket says that doesn't lead straight to its review. */
function PendingFace({ photo: { name, stage } }: { photo: Photo }) {
	const label = stageLabel(stage);
	const kind = NEEDS_A_LOOK.includes(stage.kind) ? "look" : "parked";
	if (stage.kind === "ready") {
		return <TicketFace {...stage.ticket} status={{ kind, label }} />;
	}
	if (stage.kind === "twin") {
		const { store, transactionDate, totalPaidCents, currency } = stage.receipt;
		return (
			<>
				<span className="font-semibold text-base leading-5 [overflow-wrap:anywhere]">
					{store}
				</span>
				<span className="ticket-day">
					{ticketDay(transactionDate, new Date())}
				</span>
				<span className="printed mt-2 mb-6 text-2xl leading-7 tracking-[-0.06em]">
					{formatCurrency(totalPaidCents, currency)}
				</span>
				<TicketFoot status={{ kind, label }} />
			</>
		);
	}
	return (
		<>
			<span className="sr-only">{name}</span>
			<TicketLines
				count={5}
				look={
					stage.kind === "reading"
						? "reading"
						: stage.kind === "failed"
							? "smudged"
							: "blank"
				}
			/>
			<TicketFoot status={{ kind, label }} />
		</>
	);
}
