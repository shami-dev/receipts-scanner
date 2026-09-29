import { waitUntil } from "@vercel/functions";
import { readInboundEmailEnv, selfOrigin } from "~/lib/env.server";
import {
	claimInboundEmailContinuation,
	type InboundEmailHandoff,
	processInboundEmail,
	resendEmailSource,
	startNextRunAt,
} from "~/lib/inbound-email.server";
import type { Route } from "./+types/inbound-email-continue";

/**
 * The next run of an email with more attachments than one run scans. Only
 * this deployment calls it: a run that leaves attachments past the per-email
 * limit hands the email on here, so the rest get a new function and a fresh
 * 300s rather than waiting for a Retry.
 *
 * The handoff key is the credential. It is random, stored on the email when
 * it was handed on and removed by the claim, so a key is good for one run: a
 * repeated, late or guessed request claims nothing and changes nothing.
 *
 * Answers once the claim is made; the run itself goes on under `waitUntil`,
 * like the webhook's.
 */

function status(code: number): Response {
	return new Response(null, { status: code });
}

function readHandoff(body: unknown): InboundEmailHandoff | null {
	if (typeof body !== "object" || body === null) return null;
	const { inboundEmailId, userId, key } = body as Record<string, unknown>;
	if (
		typeof inboundEmailId !== "string" ||
		typeof userId !== "string" ||
		typeof key !== "string"
	) {
		return null;
	}
	return { inboundEmailId, userId, key };
}

export async function action({ request }: Route.ActionArgs) {
	const config = readInboundEmailEnv();
	if (!config) return status(404);

	let handoff: InboundEmailHandoff | null;
	try {
		handoff = readHandoff(await request.json());
	} catch {
		return status(400);
	}
	if (!handoff) return status(400);

	// Built before the claim: once it is made, nothing may throw before the
	// run starts, or the email would sit `processing` with no run and no key.
	const source = resendEmailSource(config.RESEND_API_KEY);
	const startNextRun = startNextRunAt(selfOrigin(request));

	const claimed = await claimInboundEmailContinuation(handoff);
	if (!claimed) return status(409);

	waitUntil(
		processInboundEmail({
			inboundEmailId: handoff.inboundEmailId,
			userId: handoff.userId,
			providerEmailId: claimed.providerEmailId,
			from: claimed.from,
			subject: claimed.subject,
			source,
			previous: claimed.previous,
			chained: true,
			run: claimed.run,
			startNextRun,
		}),
	);
	return status(202);
}
