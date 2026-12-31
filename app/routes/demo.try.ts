import { randomUUID } from "node:crypto";
import { redirectDocument } from "react-router";
import { auth } from "~/lib/auth.server";
import { withDemoEnded } from "~/lib/demo.server";
import { addSampleReviews } from "~/lib/demo-data.server";

import type { Route } from "./+types/demo.try";

/**
 * A new account with the demo's waiting receipts in it, for trying out what the
 * demo itself can't do: saving, discarding, and undoing that. Only on a preview
 * or a computer of our own, whose databases hold nobody's receipts.
 */
export async function loader({ request }: Route.LoaderArgs) {
	if (!import.meta.env.DEV && process.env.VERCEL_ENV !== "preview") {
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
	await addSampleReviews(response.user.id);
	return redirectDocument("/to-review", {
		headers: await withDemoEnded(headers),
	});
}
