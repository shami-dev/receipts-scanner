import { Link } from "react-router";
import { SiteFooter } from "~/components/site/site-footer";
import { SignInLink, SiteHeader } from "~/components/site/site-header";
import { POSTER_BUTTON_PRIMARY, Poster } from "~/components/ui/poster";
import { isSignedIn } from "~/lib/is-signed-in.server";
import type { Route } from "./+types/not-found";

export function meta() {
	return [{ title: "Page not found · Receipts Scanner" }];
}

/**
 * Public, like the marketing page: the catch-all answers every unknown URL,
 * signed in or not, so only a session may offer the dashboard.
 */
export async function loader({ request }: Route.LoaderArgs) {
	return { signedIn: await isSignedIn(request) };
}

export default function NotFound({ loaderData }: Route.ComponentProps) {
	const { signedIn } = loaderData;
	return (
		<div className="site bg-band">
			<SiteHeader>
				<SignInLink isSignedIn={signedIn} />
			</SiteHeader>
			<main className="mx-auto w-full max-w-lg grow px-3 py-8">
				<Poster
					scene="lost"
					heading="h1"
					title="Page not found"
					text={
						signedIn
							? "Check the address, or go back to your dashboard."
							: "Check the address, or go back to the home page."
					}
				>
					<Link
						to={signedIn ? "/dashboard" : "/"}
						className={`btn ${POSTER_BUTTON_PRIMARY}`}
					>
						{signedIn ? "Go to dashboard" : "Go to home page"}
					</Link>
				</Poster>
			</main>
			<SiteFooter />
		</div>
	);
}
