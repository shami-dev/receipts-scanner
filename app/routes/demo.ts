import { redirect, redirectDocument } from "react-router";
import { auth } from "~/lib/auth.server";
import {
	demoIsLoaded,
	endDemoCookie,
	startDemoCookie,
} from "~/lib/demo.server";
import { loadDemo } from "~/lib/demo-data.server";

import type { Route } from "./+types/demo";

/**
 * Opens the demo. A GET, so the link can be shared; it only sets a cookie that
 * picks the public sample account.
 *
 * A signed-in user keeps their own account. A deployment without the sample
 * account answers 404 rather than opening an empty app, except a preview, which
 * loads the samples so a pull request can be looked at with receipts in it.
 *
 * `redirectDocument` because the client loader cache
 * is only emptied by non-GET requests (see the root `clientMiddleware`): a full
 * page load is what keeps an earlier account's cached pages out of the demo.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (session) return redirectDocument("/dashboard");

	if (!(await demoIsLoaded())) {
		// A preview has its own database, where nobody ran `demo:seed`.
		if (process.env.VERCEL_ENV !== "preview") {
			throw new Response("Not Found", { status: 404 });
		}
		await loadDemo();
	}
	return redirectDocument("/dashboard", {
		headers: { "Set-Cookie": await startDemoCookie() },
	});
}

/** Exit demo. A POST, so it also empties the client loader cache. */
export async function action(_: Route.ActionArgs) {
	return redirect("/", { headers: { "Set-Cookie": await endDemoCookie() } });
}
