import { data } from "react-router";
import { getSpendingsByProductForUserInRange } from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";
import {
	rankSubcategoryItems,
	type SubcategoryItemsResponse,
} from "~/lib/subcategory-items";

import type { Route } from "./+types/resources.subcategory-items";

/** A parsed instant, or `undefined` for a missing or unparseable parameter —
 *  which `getSpendingsByProductForUserInRange` reads as "no bound". */
function parseInstant(value: string | null): Date | undefined {
	if (value === null) return undefined;
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/**
 * The products behind one subcategory in one period — what a "By subcategory"
 * row fetches for itself when its id wasn't part of the dashboard loader's own
 * SSR preload of its initially-visible top rows (`dashboard.tsx`'s `loader`).
 * There is no page.
 *
 * That preload only covers a bounded top-N, not every subcategory: the
 * dashboard would otherwise carry every product of every subcategory on every
 * load — for a "Show all" row most visits never reveal, or a row a category
 * filter surfaces from outside that top-N, over an all-time range that's the
 * whole product table. This endpoint is what those rows fall back to.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const subcategoryId = url.searchParams.get("subcategoryId");
	if (!subcategoryId) {
		return data({ error: "Missing subcategoryId" }, { status: 400 });
	}

	// Caught rather than thrown: a thrown loader error would go to the
	// dashboard's error boundary and take the whole page down to reveal one
	// row's products. An expansion that fails should fail inside the row it was
	// opened from, leaving every panel around it standing.
	let rows: Awaited<ReturnType<typeof getSpendingsByProductForUserInRange>>;
	try {
		rows = await getSpendingsByProductForUserInRange(
			user.id,
			parseInstant(url.searchParams.get("from")),
			parseInstant(url.searchParams.get("to")),
			{ subcategoryId },
		);
	} catch (error) {
		console.error("subcategory items query failed", error);
		return data({ error: "Couldn't load these products" }, { status: 500 });
	}

	const response: SubcategoryItemsResponse = {
		subcategoryId,
		items: rankSubcategoryItems(rows),
	};
	return response;
}
