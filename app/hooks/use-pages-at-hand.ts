import { useEffect } from "react";
import { loadUploadSchemas } from "~/lib/cloudinary-upload.client";
import { reachServer } from "~/lib/reach-server.client";

/** The pages reached from the menu, by their route's id. */
const PAGES = [
	"routes/dashboard",
	"routes/prices",
	"routes/receipts",
	"routes/receipts.$id",
	"routes/to-review",
	"routes/to-review.receipt",
	"routes/upload",
];

/** What is read here of the list that React Router puts in every page. */
type RouteFiles = {
	module?: string;
	clientLoaderModule?: string;
	clientActionModule?: string;
	imports?: string[];
};
declare global {
	interface Window {
		__reactRouterManifest?: { routes: Record<string, RouteFiles | undefined> };
	}
}

/**
 * Fetches the code of the app's other pages once this one has settled, without
 * their data.
 *
 * In a shop the signal comes and goes. When a page's code can't be loaded,
 * React Router reloads the address instead, and without a connection that
 * leaves the browser's own error page and no app. With the code at hand only
 * the data is missing, and the page says so itself, with the menu still there.
 */
export function usePagesAtHand() {
	useEffect(() => {
		const fetchPages = async () => {
			await reachServer();
			const routes = window.__reactRouterManifest?.routes;
			if (!routes) return;
			const files = PAGES.flatMap((page) => {
				const route = routes[page];
				return [
					route?.module,
					route?.clientLoaderModule,
					route?.clientActionModule,
					...(route?.imports ?? []),
				];
			});
			for (const href of new Set(files)) {
				if (!href) continue;
				const link = document.createElement("link");
				link.rel = "modulepreload";
				link.href = href;
				document.head.append(link);
			}
			// For a photo picked without a connection.
			await loadUploadSchemas();
		};
		// Nobody waits for this, and a page opened later loads its own code.
		const timer = window.setTimeout(
			() => fetchPages().catch(() => undefined),
			SETTLED_MS,
		);
		return () => window.clearTimeout(timer);
	}, []);
}

/** By then the page that was asked for has what it needs. */
const SETTLED_MS = 2_000;
