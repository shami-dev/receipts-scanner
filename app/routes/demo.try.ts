import { randomUUID } from "node:crypto";
import { redirectDocument } from "react-router";
import { auth } from "~/lib/auth.server";
import { withDemoEnded } from "~/lib/demo.server";
import { addSampleReceipts, addSampleReviews } from "~/lib/demo-data.server";
import { isForTrying, tryingEmail } from "~/lib/trying.server";

import type { Route } from "./+types/demo.try";

/**
 * A new account with the demo's waiting receipts in it, for trying out what the
 * demo itself can't do: saving, discarding, and undoing that. With
 * `?page=receipts` they are saved ones on `/receipts`, to edit and delete, and
 * with `?page=prices` the same on `/prices`. With `?page=export` both kinds are
 * there, and the export is in the menu, under "Your account". With `?page=upload` it is an empty
 * one on `/upload`, which has the same receipts there as photos to be read.
 */
export async function loader({ request }: Route.LoaderArgs) {
	if (!isForTrying()) {
		throw new Response("Not Found", { status: 404 });
	}
	const { headers, response } = await auth.api.signUpEmail({
		body: {
			name: "Sam",
			email: tryingEmail(randomUUID()),
			password: randomUUID(),
		},
		headers: request.headers,
		returnHeaders: true,
	});
	const { id } = response.user;
	let page = new URL(request.url).searchParams.get("page");
	if (page === "receipts" || page === "prices") await addSampleReceipts(id);
	else if (page === "export") {
		page = "receipts";
		await addSampleReceipts(id);
		await addSampleReviews(id);
	} else if (page !== "upload") {
		page = "to-review";
		await addSampleReviews(id);
	}
	return redirectDocument(`/${page}`, {
		headers: await withDemoEnded(headers),
	});
}
