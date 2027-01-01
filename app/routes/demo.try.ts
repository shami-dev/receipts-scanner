import { randomUUID } from "node:crypto";
import { redirectDocument } from "react-router";
import { auth } from "~/lib/auth.server";
import { withDemoEnded } from "~/lib/demo.server";
import { addSampleReceipts, addSampleReviews } from "~/lib/demo-data.server";
import { resolveDbConfig } from "../../db/config";

import type { Route } from "./+types/demo.try";

/**
 * Whether this is a preview or a computer of our own, whose databases hold
 * nobody's receipts. A dev server can be pointed at the real one, and then it
 * isn't (`USE_REMOTE_DB`).
 */
const isForTrying = () =>
	process.env.VERCEL_ENV === "preview" ||
	(import.meta.env.DEV && !resolveDbConfig().isRemote);

/**
 * A new account with the demo's waiting receipts in it, for trying out what the
 * demo itself can't do: saving, discarding, and undoing that. With
 * `?page=receipts` they are saved ones on `/receipts`, to edit and delete.
 */
export async function loader({ request }: Route.LoaderArgs) {
	if (!isForTrying()) {
		throw new Response("Not Found", { status: 404 });
	}
	const { headers, response } = await auth.api.signUpEmail({
		body: {
			name: "Sam",
			email: `sam-${randomUUID()}@receipts-scanner.invalid`,
			password: randomUUID(),
		},
		headers: request.headers,
		returnHeaders: true,
	});
	const isReceipts =
		new URL(request.url).searchParams.get("page") === "receipts";
	if (isReceipts) await addSampleReceipts(response.user.id);
	else await addSampleReviews(response.user.id);
	return redirectDocument(isReceipts ? "/receipts" : "/to-review", {
		headers: await withDemoEnded(headers),
	});
}
