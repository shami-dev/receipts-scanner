import { data } from "react-router";
import { isDemoUser } from "~/lib/demo.server";
import { readInboundEmailEnv } from "~/lib/env.server";
import {
	getOrCreateInboundAddress,
	inboundAddressString,
	rotateInboundAddress,
} from "~/lib/inbound-address.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/resources.receipts-address";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

/**
 * The signed-in user's own address for forwarding receipts, for the menu's
 * "Forward by email" (`shell/forward-by-email.tsx`). Created on the first look,
 * as on To review: most accounts never ask for it. 404 where this deployment
 * takes no email, and in the demo, whose shared account must not get mail.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const config = readInboundEmailEnv();
	if (!config || isDemoUser(user)) {
		return data({ error: "Email isn't set up" }, { status: 404 });
	}
	const token = await getOrCreateInboundAddress(user.id);
	return data(
		{ address: inboundAddressString(token, config.INBOUND_EMAIL_DOMAIN) },
		NO_STORE,
	);
}

/** Replaces the address and answers with the new one. The old one stops at once. */
export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);
	const config = readInboundEmailEnv();
	if (!config) return data({ error: "Email isn't set up" }, { status: 404 });
	const token = await rotateInboundAddress(user.id);
	return data(
		{ address: inboundAddressString(token, config.INBOUND_EMAIL_DOMAIN) },
		NO_STORE,
	);
}
