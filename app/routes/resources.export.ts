import { data } from "react-router";
import { getExportForUser } from "~/lib/export/export-data.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/resources.export";

/** The signed-in person's own receipts, for the menu's "Export receipts". */
export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	return data(await getExportForUser(user.id), {
		headers: { "Cache-Control": "no-store" },
	});
}
