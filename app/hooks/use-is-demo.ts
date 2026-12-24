import { useRouteLoaderData } from "react-router";
import type { loader } from "~/routes/app/layout";

/**
 * Whether this page is showing the read-only demo, for hiding what the server
 * would refuse there (see `requireUser`). Read from the app layout's loader,
 * so no page has to send it itself; false anywhere outside that layout.
 */
export function useIsDemo(): boolean {
	return useRouteLoaderData<typeof loader>("routes/app/layout")?.demo ?? false;
}
