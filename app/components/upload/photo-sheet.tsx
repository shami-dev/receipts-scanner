import type { ReactNode } from "react";
import { Link } from "react-router";
import {
	type PickKind,
	useShellActions,
} from "~/components/shell/shell-actions";
import { BottomSheet } from "~/components/ui/bottom-sheet";
import { PhotoSnap } from "~/components/upload/snap";
import { formatCurrency } from "~/lib/format";
import { reviewUrl } from "~/lib/review-url";
import { ticketDay } from "~/lib/to-review-rows";
import { type Photo, type PhotoStage, uploadQueue } from "~/lib/upload-queue";
import { stageLabel } from "~/lib/upload-words";

const BUTTON = "btn h-12 rounded-key font-semibold text-base";
const PRIMARY = `${BUTTON} btn-primary`;
const PLAIN = `${BUTTON} border-rule bg-transparent text-ink shadow-none`;

/** One photo up close: how it is doing, and what can be done about it. */
export function PhotoSheet({
	photo,
	canScan,
	onClose,
}: {
	photo: Photo;
	/** There are scans left today. */
	canScan: boolean;
	onClose: () => void;
}) {
	const { key, id, name, file, isPdf, stage } = photo;
	const { title, note, text } = words(photo);
	const andClose = (act: () => void) => () => {
		onClose();
		act();
	};
	return (
		<BottomSheet
			view={`${id} ${stage.kind}`}
			title={title}
			note={note ?? name}
			onClose={onClose}
		>
			{(file || isPdf) && (
				<div aria-hidden className="sheet-snap">
					<PhotoSnap photo={photo} />
				</div>
			)}
			{text && <p className="pt-4 text-pretty text-ink">{text}</p>}
			<div className="mt-5 grid gap-2">
				<Actions photo={photo} canScan={canScan} andClose={andClose} />
				{canRemove(stage) && (
					<button
						type="button"
						className={`cursor-pointer ${BUTTON} btn-ghost text-danger-ink`}
						onClick={andClose(() => uploadQueue.remove(key))}
					>
						Remove photo
					</button>
				)}
			</div>
		</BottomSheet>
	);
}

/**
 * Not once its scan is asked for, as its receipt comes to To review all the
 * same.
 */
const canRemove = (stage: PhotoStage) =>
	stage.kind === "sending"
		? !stage.isSent
		: stage.kind !== "reading" && stage.kind !== "ready";

function words({ stage }: Photo): {
	title: string;
	note?: string;
	text?: string;
} {
	const title = stageLabel(stage);
	switch (stage.kind) {
		case "line":
			return {
				title,
				text: "Five photos are read at a time. This one starts when there is room.",
			};
		case "reading":
			return {
				title,
				text: "This takes about 20 seconds. You can close the page, and find the receipt in To review.",
			};
		case "ready":
			return {
				title: "Read before",
				note: [stage.ticket.store, stage.ticket.day, stage.ticket.total].join(
					", ",
				),
				text: "This photo's receipt still waits in To review, so no scan was used.",
			};
		case "twin": {
			const { store, transactionDate, totalPaidCents, currency } =
				stage.receipt;
			return {
				title,
				note: [
					store,
					ticketDay(transactionDate, new Date()),
					formatCurrency(totalPaidCents, currency),
				].join(", "),
				text: "You have this receipt already, so no scan was used.",
			};
		}
		case "failed":
		case "lost":
			return { title, text: stage.message };
		case "held":
			return {
				title,
				text: "The page was closed before this photo was uploaded.",
			};
		case "late":
			return { title, text: "There are no scans left today." };
		default:
			return { title };
	}
}

function Actions({
	photo: { key, file, stage },
	canScan,
	andClose,
}: {
	photo: Photo;
	canScan: boolean;
	andClose: (act: () => void) => () => void;
}): ReactNode {
	const send = andClose(() => uploadQueue.send(key));
	switch (stage.kind) {
		case "ready":
			return (
				<>
					<Link to={reviewUrl(stage.ticket.token)} replace className={PRIMARY}>
						Check receipt
					</Link>
					{canScan && (
						<button
							type="button"
							className={`cursor-pointer ${PLAIN}`}
							onClick={andClose(() => uploadQueue.readAgain(key))}
						>
							Read it again (1 scan)
						</button>
					)}
				</>
			);
		case "twin":
			return (
				<Link to={`/receipts/${stage.receipt.id}`} className={PRIMARY}>
					See the saved receipt
				</Link>
			);
		case "failed":
			return (
				<>
					{stage.canRetry && file && canScan && (
						<button
							type="button"
							className={`cursor-pointer ${PRIMARY}`}
							onClick={send}
						>
							Try again (1 scan)
						</button>
					)}
					<Replace photoKey={key} andClose={andClose} />
				</>
			);
		case "lost":
			return (
				<button
					type="button"
					className={`cursor-pointer ${PRIMARY}`}
					onClick={send}
				>
					Try again
				</button>
			);
		case "held":
			return (
				<button
					type="button"
					className={`cursor-pointer ${PRIMARY}`}
					onClick={send}
				>
					Upload photo
				</button>
			);
		default:
			return null;
	}
}

/** Another photo of the same receipt, which takes this one's place. */
function Replace({
	photoKey,
	andClose,
}: {
	photoKey: string;
	andClose: (act: () => void) => () => void;
}) {
	const { pick } = useShellActions();
	if (!pick) return null;
	const replace = (kind: PickKind) =>
		andClose(() => {
			pick(kind);
			uploadQueue.replaceWithNext(photoKey);
		});
	return (
		<>
			<button
				type="button"
				className={`cursor-pointer ${PLAIN} wide:hidden`}
				onClick={replace("camera")}
			>
				Take another photo
			</button>
			<button
				type="button"
				className={`cursor-pointer ${PLAIN} max-wide:hidden`}
				onClick={replace("files")}
			>
				Choose another file
			</button>
		</>
	);
}
