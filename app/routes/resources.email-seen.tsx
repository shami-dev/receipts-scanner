import { data } from "react-router";
import { advanceEmailSeen } from "~/lib/cookies.server";
import { readFormData } from "~/lib/form-data.server";

import type { Route } from "./+types/resources.email-seen";

/**
 * Marks emailed arrivals up to `seenAt` (Unix seconds) as told, so the
 * arrival notice stops showing them. The notice's close button and a visit
 * to /to-review post here (`postEmailSeen`); there is no page. `advanceEmailSeen` keeps the time
 * from moving into the future or backwards.
 */
export async function action({ request }: Route.ActionArgs) {
	const form = await readFormData(request);
	const seenAt = Number(form.get("seenAt"));
	if (!Number.isSafeInteger(seenAt) || seenAt < 0) {
		return data({ error: "Unknown time" }, { status: 400 });
	}
	return data(null, {
		headers: { "Set-Cookie": await advanceEmailSeen(request, seenAt) },
	});
}
