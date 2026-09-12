/**
 * Which of `/upload`'s stacked sections are on screen, and how loud the
 * dropzone is under them.
 *
 * The page can show four things above its dropzone — the expired-review
 * notice, "This batch", "Unfinished reviews" and the selection list — and only
 * some combinations of them are worth the space. Those rules live here rather
 * than inline in the route so they can be read in one place and tested without
 * a browser.
 */

export interface UploadPanelInput {
	/** `?expired=1` — the review you followed a link to is gone. */
	expired: boolean;
	/** Batch rows scanned successfully whose review is still unfinished. */
	openOkCount: number;
	/** Batch rows that failed and have not been dismissed one by one. */
	undismissedFailedCount: number;
	/** The whole-batch Dismiss is in flight — it hides the panel at once. */
	dismissing: boolean;
	/** Unfinished reviews on record, this batch's included. */
	pendingCount: number;
	/** Files picked in the browser and not yet handed to the action. */
	selectedCount: number;
	/** The scan action is running. */
	scanning: boolean;
}

export interface UploadPanels {
	/** Show "This batch". */
	batch: boolean;
	/** Show "Unfinished reviews". */
	pending: boolean;
	/** Which `Dropzone` variant to render. */
	dropzone: "hero" | "compact";
}

export function resolveUploadPanels({
	expired,
	openOkCount,
	undismissedFailedCount,
	dismissing,
	pendingCount,
	selectedCount,
	scanning,
}: UploadPanelInput): UploadPanels {
	// A batch panel with no open review left in it and no undismissed failure
	// has nothing to offer: every row left is a dimmed "Saved"/"Discarded"
	// record of work already finished, the "Start reviewing" button is gone, and
	// what is left is exactly the banner that was reported as unwanted on a
	// later visit to this page. The batch is still on record — the loader keeps
	// it — it just stops occupying the top of the screen.
	//
	// `dismissing` hides it the moment Dismiss is pressed rather than after the
	// POST, the DB write and the revalidation it takes for `lastBatch` to come
	// back null: the panel used to sit there for that whole round trip and then
	// vanish, reflowing the page under the cursor.
	const batch = !dismissing && (openOkCount > 0 || undismissedFailedCount > 0);

	// "Unfinished reviews" is an arrival state — it is what the page opens with
	// when you come back to a queue you left. In the seconds after a scan it
	// competes with the batch the user just made, and lists the same reviews
	// over again besides: every open row of that batch is also a pending
	// review. So the batch panel owns the page while it is up, and this one is
	// back as soon as it goes.
	const pending = pendingCount > 0 && !batch;

	// The hero dropzone is the landing screen's one affordance. Under a panel it
	// is a second, louder copy of "drop more" — so anything above it drops it to
	// the compact strip, the selection list and an in-flight scan included.
	const dropzone =
		expired || batch || pending || selectedCount > 0 || scanning
			? "compact"
			: "hero";

	return { batch, pending, dropzone };
}
