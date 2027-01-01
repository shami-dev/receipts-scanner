import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import type { AuthPages } from "~/components/auth/auth-pages";
import { SideReceipts } from "~/components/auth/side-receipts";
import { FoodPicture } from "~/components/food-picture";
import { Belt } from "~/components/site/belt";
import { SiteHeader } from "~/components/site/site-header";
import { guestOnlyMiddleware } from "~/lib/auth-middleware.server";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";

import type { Route } from "./+types/layout";

export const middleware: Route.MiddlewareFunction[] = [guestOnlyMiddleware];

// Server middleware only runs on a client-side navigation that makes a `.data`
// request, and none of the auth pages has a loader of its own — without this
// one, following a link to `/login` while signed in would skip the redirect.
export async function loader() {
	return null;
}

/** In the order they are usually opened in, so the belt moves on with them. */
const PAGES = ["/login", "/register", "/forgot-password", "/reset-password"];

/** Enough for a wide screen, wherever the belt has got to. */
const GROCERIES = [
	"tomato",
	"banana",
	"cheese",
	"broccoli",
	"bread",
	"carrot",
	"avocado",
	"egg",
	"coffee",
	"apple",
	"croissant",
	"strawberry",
	"juice",
	"pepper",
	"salmon",
	"chocolate",
	"pear",
	"butter",
	"mushroom",
	"orange",
	"pineapple",
	"cookie",
	"yoghurt",
	"grape",
	"lemon",
	"onion",
	"tea",
	"crisps",
	"milk",
	"cherry",
	"oil",
	"melon",
	"doughnut",
	"peach",
] as const satisfies readonly FoodPictureName[];

/** Swaps what comes after the form: the other way in. */
const OTHER_WAY: Record<string, { ask: string; to: string; label: string }> = {
	"/login": {
		ask: "New here?",
		to: "/register",
		label: "Create an account",
	},
	"/register": { ask: "Have an account?", to: "/login", label: "Sign in" },
};

/**
 * The counter the account pages share: groceries on the belt, and the form as
 * a receipt that comes out of the bar. Going on to another page prints the next
 * one. The email typed comes along, a password never does.
 */
export default function AuthLayout() {
	const { pathname, key } = useLocation();
	const [firstKey] = useState(key);
	const [email, setEmail] = useState("");
	const pages: AuthPages = {
		email,
		onEmail: setEmail,
		isNext: key !== firstKey,
	};
	const other = OTHER_WAY[pathname];

	return (
		<div className="flex min-h-dvh flex-col overflow-x-clip bg-band">
			<SiteHeader />
			<main className="flex-1 pt-3 wide:pt-10">
				<Belt step={Math.max(0, PAGES.indexOf(pathname))}>
					{GROCERIES.map((name) => (
						<FoodPicture key={name} name={name} />
					))}
				</Belt>
				<div className="pass-row">
					<SideReceipts side="left" />
					<Outlet context={pages} />
					<SideReceipts side="right" />
				</div>
				{other && (
					<p className="mt-4 text-center">
						{other.ask}{" "}
						<Link to={other.to} className="pass-way">
							{other.label}
						</Link>
					</p>
				)}
			</main>
			{/* On the page to register, a sentence over the button links to it. */}
			<footer className="flex min-h-18 items-center justify-center py-3">
				{pathname !== "/register" && (
					<Link
						to="/privacy"
						className="focus-ring-inset flex min-h-11 items-center rounded-key px-3 underline underline-offset-[3px] hover:text-ink"
					>
						Privacy
					</Link>
				)}
			</footer>
		</div>
	);
}
