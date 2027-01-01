import { data, redirect } from "react-router";
import { redirectWithToast } from "~/lib/flash.server";
import { readFormData, readIds } from "~/lib/form-data.server";
import { requireUser } from "~/lib/require-user.server";
import { undoReviews } from "~/lib/review-outcome.server";
import { reviewUrl } from "~/lib/review-url";

import type { Route } from "./+types/to-review.undo";

/**
 * Brings back the receipts that were just saved or discarded, and opens the one
 * if it was one. A receipt can wait a minute for this (`UNDO_MS`), which is
 * longer than its toast stays up.
 */
export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);
	const tokens = readIds(await readFormData(request), "token");
	if (!tokens) return data({ failed: true }, { status: 400 });

	const back = await undoReviews(tokens, user.id);
	const [first] = back;
	if (first === undefined) {
		return redirectWithToast("/to-review", {
			tone: "warning",
			picture: "missing",
			title: "Too late to undo",
			text: "A saved receipt is in Receipts. A discarded one is gone.",
		});
	}
	return redirect(back.length === 1 ? reviewUrl(first) : "/to-review");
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
