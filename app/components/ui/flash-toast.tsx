import { useState } from "react";
import { Toast } from "~/components/ui/toast";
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
	const [dismissedId, setDismissedId] = useState<string | null>(null);
	if (toast === null || toast.id === dismissedId) return null;
	const { id, ...message } = toast;
	return <Toast key={id} {...message} onDismiss={() => setDismissedId(id)} />;
}
