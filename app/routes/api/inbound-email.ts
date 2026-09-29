import { waitUntil } from "@vercel/functions";
import { Resend, type WebhookEventPayload } from "resend";
import { readInboundEmailEnv, selfOrigin } from "~/lib/env.server";
import {
	processInboundEmail,
	recordInboundEmail,
	resendEmailSource,
	resolveInboundUser,
	startNextRunAt,
} from "~/lib/inbound-email.server";
import type { Route } from "./+types/inbound-email";

/**
 * Resend Inbound's webhook: an email arrived at a receiving address.
 *
 * Answers fast and does the work later. Extraction takes up to 120s per
 * attachment, far past the time a webhook sender waits before calling the
 * delivery failed and retrying — so the response goes back as soon as the
 * email is recorded, and `waitUntil` keeps the function alive for the rest.
 *
 * Every outcome past signature verification is a 200, including an address
 * that matches nobody: a distinguishable answer would let anyone holding a
 * valid signature — or reading Resend's delivery logs — probe which tokens
 * exist. Only a bad signature is refused, so Resend's own dashboard shows a
 * misconfigured secret as the failure it is.
 */

function status(code: number): Response {
	return new Response(null, { status: code });
}

export async function action({ request }: Route.ActionArgs) {
	const config = readInboundEmailEnv();
	// A deployment without a receiving domain has no such endpoint.
	if (!config) return status(404);

	// Verified against the raw text: the signature covers the exact bytes
	// sent, which a parse-and-reserialize would not reproduce.
	const payload = await request.text();
	let event: WebhookEventPayload;
	try {
		// `verify` checks against the secret alone; the client only needs a
		// key to exist, and this one is required by the config anyway.
		event = new Resend(config.RESEND_API_KEY).webhooks.verify({
			payload,
			headers: {
				id: request.headers.get("svix-id") ?? "",
				timestamp: request.headers.get("svix-timestamp") ?? "",
				signature: request.headers.get("svix-signature") ?? "",
			},
			webhookSecret: config.RESEND_WEBHOOK_SECRET,
		});
	} catch {
		return status(401);
	}

	// The webhook may be subscribed to more than this one event; the rest are
	// acknowledged so Resend does not retry them.
	if (event.type !== "email.received") return status(200);
	const { data } = event;

	const userId = await resolveInboundUser(
		[...(data.to ?? []), ...(data.received_for ?? [])],
		config.INBOUND_EMAIL_DOMAIN,
	);
	if (!userId) return status(200);

	const receivedAt = new Date(data.created_at);
	const subject = data.subject?.trim() || null;
	const inboundEmailId = await recordInboundEmail({
		userId,
		providerEmailId: data.email_id,
		from: data.from,
		subject,
		receivedAt: Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt,
	});
	// Already recorded: this is a retry of a delivery that was answered too
	// late, and its attachments are already being (or have been) processed.
	if (!inboundEmailId) return status(200);

	waitUntil(
		processInboundEmail({
			inboundEmailId,
			userId,
			providerEmailId: data.email_id,
			from: data.from,
			subject,
			source: resendEmailSource(config.RESEND_API_KEY),
			// More attachments than one run scans go on to the next run here.
			startNextRun: startNextRunAt(selfOrigin(request)),
		}),
	);
	return status(200);
}
