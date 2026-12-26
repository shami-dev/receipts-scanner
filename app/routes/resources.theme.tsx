import { data } from "react-router";
import { themeCookie } from "~/lib/cookies.server";
import { readFormData } from "~/lib/form-data.server";
import { isTheme } from "~/lib/theme";

import type { Route } from "./+types/resources.theme";

/**
 * Persist (or clear) the visitor's theme choice. The nav toggle posts here with
 * `useFetcher`; there is no page. `theme` is one of the pinned themes to fix a
 * choice, or `"system"` to forget it and fall back to the OS preference.
 */
export async function action({ request }: Route.ActionArgs) {
	const form = await readFormData(request);
	const choice = form.get("theme");

	if (choice === "system") {
		return data(null, {
			headers: { "Set-Cookie": await themeCookie.serialize("", { maxAge: 0 }) },
		});
	}

	if (!isTheme(choice)) {
		return data({ error: "Unknown theme" }, { status: 400 });
	}

	return data(null, {
		headers: { "Set-Cookie": await themeCookie.serialize(choice) },
	});
}
