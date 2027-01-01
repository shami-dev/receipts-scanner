import { Link } from "react-router";
import { BinLine, DownArrowLine } from "~/components/line-icons";
import { useBarHeight } from "~/hooks/use-bar-height";

/** What is being sent, whose button then says so. */
export type Sending = "save" | "later" | "discard" | null;

export const BAR_BUTTON =
	"btn h-12 flex-nowrap gap-1 whitespace-nowrap rounded-key border-0 px-4 font-semibold text-base shadow-none @min-[640px]/desk:px-5";
/** The two on the right are as wide as what they say where there is room. */
const WIDE = "grow @min-[640px]/desk:min-w-44 @min-[640px]/desk:grow-0";
export const BAR_CHECK = `${BAR_BUTTON} ${WIDE} bg-(--look) text-ink`;
export const BAR_SAVE = `${BAR_BUTTON} btn-primary`;

/**
 * The bar under the open receipt, which stays in view: leave it for later, go
 * to the next thing to check, or save. Discard joins it where there is room; on
 * a phone it is in the bar at the top, away from Save.
 *
 * Nothing left to check never holds Save back: the person has the paper.
 */
export function OpenReceiptBar({
	toCheck,
	sending,
	isDemo,
	onNext,
	onLater,
	onSave,
	onDiscard,
}: {
	toCheck: number;
	sending: Sending;
	/** Nothing can be saved there, so it offers an account instead. */
	isDemo: boolean;
	onNext: () => void;
	/** Left out while there is nothing to keep: then it only goes back. */
	onLater?: () => void;
	onSave: () => void;
	onDiscard: () => void;
}) {
	const ref = useBarHeight();
	const isBusy = sending !== null;
	const next = toCheck > 0 && (
		<button
			type="button"
			className={`${BAR_CHECK} cursor-pointer`}
			onClick={onNext}
		>
			{`${toCheck} to check`}
			<DownArrowLine className="size-5" />
		</button>
	);
	if (isDemo) {
		return (
			<div ref={ref} data-save-bar className="save-bar">
				{next}
				<Link to="/register" className={`${BAR_SAVE} ${WIDE}`}>
					Create account
				</Link>
			</div>
		);
	}

	const laterLook = `${BAR_BUTTON} bg-page text-ink`;
	return (
		<div ref={ref} data-save-bar className="save-bar">
			<button
				type="button"
				disabled={isBusy}
				className={`${BAR_BUTTON} btn-ghost -ml-5 mr-auto hidden font-medium text-danger-ink @min-[640px]/desk:inline-flex`}
				onClick={onDiscard}
			>
				<BinLine className="size-5" />
				{sending === "discard" ? "Discarding…" : "Discard"}
			</button>
			{onLater ? (
				<button
					type="button"
					disabled={isBusy}
					className={`${laterLook} cursor-pointer`}
					onClick={onLater}
				>
					{sending === "later" ? "Keeping…" : "Later"}
				</button>
			) : (
				<Link to="/to-review" className={laterLook}>
					Later
				</Link>
			)}
			{next}
			<button
				type="button"
				disabled={isBusy}
				className={`${BAR_SAVE} ${toCheck > 0 ? "min-w-21 @min-[640px]/desk:min-w-44" : WIDE} cursor-pointer`}
				onClick={onSave}
			>
				{sending === "save" ? "Saving…" : "Save"}
			</button>
		</div>
	);
}
