import { auth } from "~/lib/auth.server";

/**
 * Whether a visitor of a public page has a session, for which way in to offer.
 * A failed lookup reads as signed out: the page has to show all the same.
 */
export async function isSignedIn(request: Request): Promise<boolean> {
	const session = await auth.api
		.getSession({ headers: request.headers })
		.catch(() => null);
	return session !== null;
}
