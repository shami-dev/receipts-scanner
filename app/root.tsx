import {
	isRouteErrorResponse,
	Link,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	type ShouldRevalidateFunctionArgs,
	useLocation,
	useRouteLoaderData,
} from "react-router";

import { ErrorStack } from "~/components/route-error-boundary";
import { SiteHeader } from "~/components/site/site-header";
import { POSTER_BUTTON_PRIMARY, Poster } from "~/components/ui/poster";
import type { Route } from "./+types/root";
import { hasUnsavedChanges } from "./hooks/use-unsaved-changes-guard";
import { movesOffline, onlyHashChanges } from "./lib/app-shell";
import { APP_VERSION, reloadForVersion } from "./lib/app-version";
import { parseTheme } from "./lib/cookies.server";
import { dropAllKeptDrafts } from "./lib/kept-draft";
import { clearLoaderCache, servedFromLoaderCache } from "./lib/loader-cache";
import { countPickedFiles, takePickedFiles } from "./lib/picked-files";
import { onlyFindChanges } from "./lib/prices/find-link";
import { uploadQueue } from "./lib/upload-queue";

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
import "./app.css";

/** In the browser: an action ran, and the page hasn't been loaded since. */
let followsAction = false;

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
		followsAction = true;
		clearLoaderCache();
		if (new URL(request.url).pathname === "/logout") {
			dropAllKeptDrafts();
			uploadQueue.close();
			takePickedFiles();
		}
	},
	// After a deploy an open page gets data that its code doesn't know, so it is
	// loaded anew: at the next page where nothing is lost by it.
	async ({ request }, next) => {
		const results = await next();
		if (request.method !== "GET" || results.root?.type !== "data") {
			return results;
		}
		const { pathname } = new URL(request.url);
		const staysOnUpload =
			pathname === "/upload" && window.location.pathname === "/upload";
		// What follows an action brings its message, with Undo, and only once.
		const isSafe =
			!followsAction &&
			!hasUnsavedChanges() &&
			countPickedFiles() === 0 &&
			!uploadQueue.wouldMiss(staysOnUpload);
		followsAction = false;
		const reload = isSafe && reloadForVersion(results.root.result, request.url);
		if (reload) throw reload;
		return results;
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
	if (onlyFindChanges({ currentUrl, nextUrl, formMethod })) return false;
	if (movesOffline({ online: navigator.onLine, formMethod })) return false;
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
	return { theme: await parseTheme(request), version: APP_VERSION };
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
	const { pathname, search } = useLocation();
	const isLost = isRouteErrorResponse(error) && error.status === 404;
	let details = isLost
		? "Check the address and try again."
		: "Your receipts are safe — only this page failed to load. Try again in a moment.";
	let stack: string | undefined;

	if (import.meta.env.DEV && error && error instanceof Error) {
		details = error.message;
		stack = error.stack;
	}

	// Whole new pages: whatever broke, the next one starts from nothing.
	return (
		<div className="site bg-band">
			<SiteHeader />
			<main className="mx-auto w-full max-w-lg grow px-3 py-8">
				<Poster
					scene={isLost ? "lost" : "unplugged"}
					heading="h1"
					title={isLost ? "Page not found" : "Couldn't load this page"}
					text={details}
				>
					<Link
						to={isLost ? "/dashboard" : { pathname, search }}
						reloadDocument
						className={`btn ${POSTER_BUTTON_PRIMARY}`}
					>
						{isLost ? "Go to dashboard" : "Try again"}
					</Link>
				</Poster>
				{stack && <ErrorStack stack={stack} />}
			</main>
		</div>
	);
}
