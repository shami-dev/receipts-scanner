import { type MiddlewareFunction, redirect } from "react-router";
import { auth } from "./auth.server";
import { userContext } from "./context";
import { requireUser } from "./require-user.server";

/**
 * Signed-in only: sends a guest to `/login`, otherwise puts the user on
 * `context` for every loader and action below. One session lookup per request
 * however many of them run.
 */
export const requireUserMiddleware: MiddlewareFunction<Response> = async ({
	request,
	context,
}) => {
	context.set(userContext, await requireUser(request));
};

/** Guest only: a signed-in user has no business on the auth pages. */
export const guestOnlyMiddleware: MiddlewareFunction<Response> = async ({
	request,
}) => {
	const session = await auth.api.getSession({ headers: request.headers });
	if (session) {
		throw redirect("/dashboard");
	}
};
