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
	/**
	 * Of those, the ones the batch panel does not already list — drafts left
	 * over from an earlier sitting. Every open row of the current batch is also
	 * a pending review, and those are the duplicates; these are not.
	 *
	 * The caller owes this one an invariant, because nothing here can check it:
	 * it must be the count of pending reviews **not** covered by an open batch
	 * row, taken in the same render as `pendingCount` and from the same list the
	 * panel will go on to draw. Count something else and a draft can end up in
	 * neither panel — which is the whole failure this input exists to prevent.
	 */
	pendingOutsideBatchCount: number;
	/** Files picked in the browser and not yet handed to the action. */
	selectedCount: number;
	/** The scan action is running. */
	scanning: boolean;
}

/**
 * Which unfinished reviews "Unfinished reviews" lists: none, every one on
 * record, or only the ones the batch panel is not already offering a Review
 * link for.
 */
export type PendingList = "none" | "all" | "outside-batch";

export interface UploadPanels {
	/** Show "This batch". */
	batch: boolean;
	/** What "Unfinished reviews" lists, if anything. */
	pending: PendingList;
	/** Which `Dropzone` variant to render. */
	dropzone: "hero" | "compact";
}

export function resolveUploadPanels({
	expired,
	openOkCount,
	undismissedFailedCount,
	dismissing,
	pendingCount,
	pendingOutsideBatchCount,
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
	// when you come back to a queue you left. Under a batch panel it must not
	// repeat that batch's own rows: every open row up there is also a pending
	// review, and listing each one twice, once per panel, is what made this
	// panel read as competing with the batch the user had just made.
	//
	// What it must NOT do is take the whole queue away with them. A draft from
	// an earlier sitting is not in the batch panel at all, so hiding it leaves
	// no way to reach it — one stuck failure row could bury three receipts the
	// user still owed. Those keep their panel; the batch's own rows wait for
	// the batch panel to go. In the ordinary case — just scanned, nothing older
	// on record — there are none of them and nothing shows, which is the whole
	// point: only the broken case behaves differently.
	const pending: PendingList = batch
		? pendingOutsideBatchCount > 0
			? "outside-batch"
			: "none"
		: pendingCount > 0
			? "all"
			: "none";

	// The hero dropzone is the landing screen's one affordance. Under a panel it
	// is a second, louder copy of "drop more" — so anything above it drops it to
	// the compact strip, the selection list and an in-flight scan included.
	const dropzone =
		expired || batch || pending !== "none" || selectedCount > 0 || scanning
			? "compact"
			: "hero";

	return { batch, pending, dropzone };
}
