import { Outlet, redirect } from "react-router";
import { auth } from "~/lib/auth.server";

import type { Route } from "./+types/layout";

export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (session) {
		return redirect("/dashboard");
	}
	return null;
}

export default function AuthLayout() {
	return <Outlet />;
}
