import { Outlet } from "react-router";
import { guestOnlyMiddleware } from "~/lib/auth-middleware.server";

import type { Route } from "./+types/layout";

export const middleware: Route.MiddlewareFunction[] = [guestOnlyMiddleware];

// Server middleware only runs on a client-side navigation that makes a `.data`
// request, and none of the auth pages has a loader of its own — without this
// one, following a link to `/login` while signed in would skip the redirect.
export async function loader() {
	return null;
}

export default function AuthLayout() {
	return <Outlet />;
}
