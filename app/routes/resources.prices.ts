import { data } from "react-router";
import { dayOf } from "~/lib/insights/period";
import { withLoaderCache } from "~/lib/loader-cache";
import { buildPriceBook } from "~/lib/prices/price-book.server";
import { getInsightReceiptsForUser } from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/resources.prices";

/** What the price search looks in, for the pages that don't have it already. */
export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const receipts = await getInsightReceiptsForUser(user.id);
	return data(
		{ book: buildPriceBook(receipts, dayOf(new Date())) },
		{ headers: { "Cache-Control": "no-store" } },
	);
}

/**
 * No signal in a store is nothing to end the page for: without a book the
 * search offers to try again.
 */
export async function clientLoader({
	request,
	serverLoader,
}: Route.ClientLoaderArgs) {
	try {
		return await withLoaderCache(request, serverLoader);
	} catch (error) {
		// Signed out meanwhile, or left the page.
		if (error instanceof Response || request.signal.aborted) throw error;
		return { book: null };
	}
}
