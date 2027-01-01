import { useState } from "react";
import { PrefetchPageLinks } from "react-router";
import { Toast, type ToastAction } from "~/components/ui/toast";
import { type Undo, undoPath, useUndo } from "~/hooks/use-undo";
import type { FlashToast as Flash } from "~/lib/flash.server";

/**
 * The toast a loader read off the flash cookie (`readFlash`), shown until it is
 * dismissed or times out.
 *
 * Dismissal is remembered by the flash's `id` rather than as a plain flag, so a
 * later flash with the same text — a second save landing on the same mounted
 * page — still shows, with its full time. Revalidating the page clears it on
 * its own: the flash was consumed by the first read, so the next load returns
 * `null`.
 */
export function FlashToast({ toast }: { toast: Flash | null }) {
	const undo = useUndo();
	const [dismissedId, setDismissedId] = useState<string | null>(null);
	if (undo.failed) return <UndoFailedToast failed={undo.failed} />;
	if (toast === null || toast.id === dismissedId) return null;
	const { id, action, ...message } = toast;
	return (
		<>
			{/* Its code is there by the time it's pressed: fetched only then, a
			    connection lost in between would reload the page, without an Undo. */}
			{action && "undo" in action && (
				<PrefetchPageLinks page={undoPath(action.undo)} />
			)}
			<Toast
				key={id}
				{...message}
				action={toastAction(action, undo)}
				onDismiss={() => setDismissedId(id)}
			/>
		</>
	);
}

function toastAction(
	action: Flash["action"],
	{ undo }: Undo,
): ToastAction | undefined {
	return action && "undo" in action
		? { label: action.label, onClick: () => undo(action.undo) }
		: action;
}

/** Shown in place of the toast whose Undo got no answer. */
export function UndoFailedToast({
	failed,
}: {
	failed: NonNullable<Undo["failed"]>;
}) {
	return (
		<Toast
			tone="error"
			picture="torn"
			title="Couldn't undo that"
			text="Check your connection."
			action={{ label: "Try again", onClick: failed.tryAgain }}
			onDismiss={failed.dismiss}
		/>
	);
}
