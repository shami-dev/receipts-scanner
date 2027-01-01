import { data } from "react-router";
import { dayOf } from "~/lib/insights/period";
import { buildPriceBook } from "~/lib/prices/price-book.server";
import { getInsightReceiptsForUser } from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/resources.prices";

/** What the price search looks in, for a page that doesn't have it already. */
export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const receipts = await getInsightReceiptsForUser(user.id);
	return data(buildPriceBook(receipts, dayOf(new Date())), {
		headers: { "Cache-Control": "no-store" },
	});
}
