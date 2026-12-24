import { data, redirect } from "react-router";
import { auth } from "./auth.server";
import type { SessionUser } from "./context";
import { DEMO_USER, hasDemoCookie } from "./demo.server";
import { refreshDemoDates } from "./demo-data.server";

const READ_METHODS = new Set(["GET", "HEAD"]);

/**
 * The user a request acts as: the signed-in one, or the sample account for a
 * demo visitor. Anyone else goes to `/login`.
 *
 * This is the one place the demo is made read-only. Every action behind the
 * app layout, and any resource route that calls this itself, gets its user
 * here, so a write is refused before any route code runs, including code
 * written later by someone not thinking about the demo.
 */
export async function requireUser(request: Request): Promise<SessionUser> {
	const session = await auth.api.getSession({ headers: request.headers });
	if (session) return session.user;

	if (!(await hasDemoCookie(request))) {
		throw redirect("/login");
	}
	if (!READ_METHODS.has(request.method)) {
		throw data(
			{ error: "You can't change the sample receipts" },
			{ status: 403 },
		);
	}
	try {
		await refreshDemoDates();
	} catch (error) {
		// Dates a few days old are still a working demo.
		console.error("Couldn't refresh the demo's dates", error);
	}
	return DEMO_USER;
}
