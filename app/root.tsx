import {
	isRouteErrorResponse,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	type ShouldRevalidateFunctionArgs,
	useRouteLoaderData,
} from "react-router";

import type { Route } from "./+types/root";
import { onlyHashChanges } from "./lib/app-shell";
import { parseTheme } from "./lib/cookies.server";
import { dropAllKeptDrafts } from "./lib/kept-draft";
import { clearLoaderCache, servedFromLoaderCache } from "./lib/loader-cache";
import { takePickedFiles } from "./lib/picked-files";
import { forgetAllUploadFiles } from "./lib/saved-upload-files";

export function meta(_: Route.MetaArgs) {
	return [{ title: "Receipts Scanner" }];
}

/** The receipt with the barcode. Drawn by hand; the files are in `public/`. */
export const links: Route.LinksFunction = () => [
	{ rel: "icon", href: "/favicon.ico", sizes: "32x32" },
	{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
	{ rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
	{ rel: "manifest", href: "/site.webmanifest" },
];

// Self-hosted IBM Plex — latin + latin-ext, only the weights the tokens use.
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import "@fontsource/ibm-plex-sans/latin-400-italic.css";
import "@fontsource/ibm-plex-sans/latin-500-italic.css";
import "@fontsource/ibm-plex-sans/latin-ext-400.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
// Loaded before app.css so the `.rdp-root` token overrides there win on source order.
import "react-day-picker/style.css";
import "./app.css";

/**
 * Every action may change what a cached page shows, so the client loader cache
 * is emptied before any of them runs — a form post, a fetcher, sign-out.
 * Sign-in and sign-out are posts too, which is what keeps one account's cached
 * pages from ever showing to the next: keep any new auth flow a non-GET action.
 *
 * Signing out also clears the unfinished work kept in this browser: photos
 * waiting on /upload and unsaved edits to a receipt.
 */
export const clientMiddleware: Route.ClientMiddlewareFunction[] = [
	({ request }) => {
		if (request.method === "GET") return;
		clearLoaderCache();
		if (new URL(request.url).pathname === "/logout") {
			dropAllKeptDrafts();
			void forgetAllUploadFiles();
			takePickedFiles();
		}
	},
];

/**
 * Skipped when the page comes from the client loader cache, like the app
 * layout's — otherwise this one loader alone would still cost a server request
 * on every cached back navigation. The theme only changes through an action,
 * which always revalidates.
 */
export function shouldRevalidate({
	currentUrl,
	nextUrl,
	formMethod,
	defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
	if (onlyHashChanges({ currentUrl, nextUrl, formMethod })) return false;
	if (servedFromLoaderCache({ currentUrl, nextUrl, formMethod })) return false;
	return defaultShouldRevalidate;
}

export async function loader({ request }: Route.LoaderArgs) {
	// An explicit theme choice (the nav toggle) rides in a cookie; while it is
	// absent the value is null and the app follows the OS `prefers-color-scheme`
	// with no `data-theme` attribute. Read here so the server render already
	// carries the right theme — a client-only toggle flashes on every load.
	//
	// The document render now varies by cookie. No route sets `Cache-Control:
	// public` today, so nothing shared-caches this; if one ever does, it needs a
	// `Vary: Cookie` (or a `headers` export here) so one visitor's theme is not
	// served to everyone.
	return { theme: await parseTheme(request) };
}

export function Layout({ children }: { children: React.ReactNode }) {
	// `useRouteLoaderData` (not `useLoaderData`) so this still resolves when the
	// error boundary renders inside the same Layout.
	const theme = useRouteLoaderData<typeof loader>("root")?.theme ?? null;
	return (
		<html
			lang="en-GB"
			data-theme={theme ?? undefined}
			style={
				theme
					? { colorScheme: theme === "night" ? "dark" : "light" }
					: undefined
			}
		>
			<head>
				<meta charSet="utf-8" />
				<meta
					name="viewport"
					content="width=device-width, initial-scale=1, viewport-fit=cover"
				/>
				<Meta />
				<Links />
			</head>
			<body>
				{children}
				<ScrollRestoration />
				<Scripts />
			</body>
		</html>
	);
}

export default function App() {
	return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	let message = "Error";
	let details =
		"Your receipts are safe — only this page failed to load. Try again in a moment.";
	let stack: string | undefined;

	if (isRouteErrorResponse(error)) {
		message = error.status === 404 ? "Page not found" : "Error";
		details =
			error.status === 404
				? "Check the address, or go back to your dashboard."
				: error.statusText || details;
	} else if (import.meta.env.DEV && error && error instanceof Error) {
		details = error.message;
		stack = error.stack;
	}

	return (
		<main className="pt-16 p-4 container mx-auto">
			<h1>{message}</h1>
			<p>{details}</p>
			{stack && (
				<pre className="w-full p-4 overflow-x-auto">
					<code>{stack}</code>
				</pre>
			)}
		</main>
	);
}
