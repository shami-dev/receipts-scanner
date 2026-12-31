import { Link } from "react-router";
import { useBarHeight } from "~/hooks/use-bar-height";

interface ReviewSaveBarProps {
	/** What is going on, over the buttons: "Saving…", or how much was changed. */
	headline: string;
	detail?: string;
	/** Holds Save back without the busy state: nothing changed yet. */
	saveDisabled: boolean;
	isSaving: boolean;
	cancelHref: string;
}

/**
 * The bar under a saved receipt's form, which stays in view: Cancel at the
 * left, Save at the right, and what is going on above them. Flush to the bottom
 * edge, so no content shows through under it, and as wide as its column.
 *
 * Save is a plain `type="submit"`: the form around it has the handler.
 */
export function ReviewSaveBar({
	headline,
	detail,
	saveDisabled,
	isSaving,
	cancelHref,
}: ReviewSaveBarProps) {
	const ref = useBarHeight();
	return (
		<div
			ref={ref}
			// Read by `belowPinnedPhoto`, which leaves these buttons out.
			data-save-bar
			className="sticky bottom-0 z-20 flex flex-wrap items-center gap-x-2 gap-y-2 rounded-box border border-hairline bg-base-100 px-3 pt-3 pb-[max(0.75rem,var(--safe-bottom))] sm:gap-x-4 sm:px-4"
		>
			<div className="min-w-0 basis-full text-sm">
				<p className="font-medium">{headline}</p>
				{detail && (
					<p className="mt-1 text-base-content/70 text-xs">{detail}</p>
				)}
			</div>
			<Link
				to={cancelHref}
				className={`btn btn-ghost btn-sm mr-auto text-error ${isSaving ? "btn-disabled" : ""}`}
				aria-disabled={isSaving}
				onClick={(event) => {
					if (isSaving) event.preventDefault();
				}}
			>
				Cancel
			</Link>
			<button
				id="save-receipt"
				type="submit"
				className="btn btn-primary btn-sm"
				disabled={isSaving || saveDisabled}
			>
				{isSaving && <span className="loading loading-spinner loading-xs" />}
				{isSaving ? "Saving…" : "Save changes"}
			</button>
		</div>
	);
}
