import { Link } from "react-router";
import { auth } from "~/lib/auth.server";
import type { Route } from "./+types/not-found";

export function meta() {
	return [{ title: "Page not found · Receipts Scanner" }];
}

/**
 * Public, like the marketing page: the catch-all answers every unknown URL,
 * signed in or not, so only a session may offer the dashboard. A failed
 * lookup reads as signed out: the 404 must still render.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api
		.getSession({ headers: request.headers })
		.catch(() => null);
	return { signedIn: session !== null };
}

export default function NotFound({ loaderData }: Route.ComponentProps) {
	const { signedIn } = loaderData;
	return (
		<main className="min-h-screen flex flex-col items-center justify-center px-4 text-center">
			<h1 className="text-4xl font-bold mb-4">Page not found</h1>
			<p className="text-muted-foreground mb-6">
				{signedIn
					? "Check the address, or go back to your dashboard."
					: "Check the address, or go back to the home page."}
			</p>
			<Link to={signedIn ? "/dashboard" : "/"} className="btn btn-primary">
				{signedIn ? "Go to dashboard" : "Go to home page"}
			</Link>
		</main>
	);
}
