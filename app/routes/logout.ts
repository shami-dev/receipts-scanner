import { redirect } from "react-router";
import { auth } from "~/lib/auth.server";
import { withDemoEnded } from "~/lib/demo.server";

import type { Route } from "./+types/logout";

/**
 * Sign-out. Action only: the account menu's Sign out button posts here. Signing
 * out on a GET would let any link or prefetch end the session.
 */
export async function action({ request }: Route.ActionArgs) {
	const { headers } = await auth.api.signOut({
		headers: request.headers,
		returnHeaders: true,
	});
	// `headers` expires the session cookies; without them on the redirect the
	// browser would keep sending a cookie for a session that no longer exists.
	return redirect("/", { headers: await withDemoEnded(headers) });
}
