import { data, redirect } from "react-router";
import { redirectWithToast } from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";
import { undoDeletion } from "~/lib/receipt-removal.server";
import { receiptHref } from "~/lib/receipts-link";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/receipts.undo";

/**
 * Brings back a receipt that was just deleted, and opens it over the list it
 * was deleted from. It can wait a minute for this (`UNDO_MS`), which is longer
 * than its toast stays up.
 */
export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);
	const form = await readFormData(request);
	const [id, list] = [form.get("receipt"), form.get("list")];
	if (typeof id !== "string") return data({ failed: true }, { status: 400 });

	if (await undoDeletion(user.id, id)) {
		const params = new URLSearchParams(typeof list === "string" ? list : "");
		return redirect(receiptHref(id, params));
	}
	return redirectWithToast("/receipts", {
		tone: "warning",
		picture: "missing",
		title: "Too late to undo",
		text: "The receipt is gone for good.",
	});
}

/**
 * A request that got no answer, say with the phone offline, is one to try again
 * and not a page that failed. The status keeps the router from loading the page
 * again, which would fail too. Asking twice is safe.
 */
export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	try {
		return await serverAction();
	} catch (error) {
		if (request.signal.aborted || !(error instanceof Error)) throw error;
		return data({ failed: true }, { status: 503 });
	}
}
