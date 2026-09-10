import { data } from "react-router";
import { getSpendingsByProductForUserInRange } from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";
import type { SubcategoryItemsResponse } from "~/lib/subcategory-items";

import type { Route } from "./+types/resources.subcategory-items";

/** A parsed instant, or `undefined` for a missing or unparseable parameter —
 *  which `getSpendingsByProductForUserInRange` reads as "no bound". */
function parseInstant(value: string | null): Date | undefined {
	if (value === null) return undefined;
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/**
 * The products behind one subcategory in one period — what the "By
 * subcategory" panel loads when a row is expanded. There is no page.
 *
 * Fetched on expansion rather than shipped with the dashboard loader: the
 * dashboard would otherwise carry every product of every subcategory on every
 * load, for an expansion most visits never open, and an all-time range makes
 * that the whole product table.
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
		return data({ error: "Could not load items" }, { status: 500 });
	}

	const response: SubcategoryItemsResponse = {
		subcategoryId,
		// Ranked like every other list on the page; name breaks the tie so the
		// order does not depend on SQLite's.
		items: rows
			.filter((row) => row.totalCents > 0)
			.sort(
				(a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name),
			),
	};
	return response;
}
