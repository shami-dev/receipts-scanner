import { createHash } from "node:crypto";
import { ipAddress } from "@vercel/functions";
import { eq, lt, lte, or, sql } from "drizzle-orm";
import { data } from "react-router";
import { db, schema } from "../../db";

const { authRateLimit } = schema;

/**
 * Attempt caps for the signed-out auth forms, and for the password that
 * confirms deleting an account.
 *
 * Their actions call better-auth through `auth.api.*`, which never reaches
 * better-auth's own limiter (that runs only in its HTTP router, from process
 * memory). So these forms are bounded here, in a table, for the reason
 * `rate-limit.server.ts` gives: on Vercel the next request is usually a
 * different lambda, and an in-memory bucket would cap nothing.
 *
 * Every attempt counts against two buckets, and both have to have room:
 * - per email — bounds guessing one account's password, however many IPs it
 *   comes from;
 * - per IP — bounds one client working through many emails (credential
 *   stuffing, sign-up spam, reset-email spam), so it is looser: a household or
 *   office can share one address.
 *
 * Each action has its own buckets, so failed sign-ins never block a password
 * reset.
 */
export const AUTH_RATE_LIMITS = {
	windowMs: 15 * 60 * 1000,
	perEmail: 5,
	perIp: 20,
} as const;

export type AuthAttemptKind =
	| "sign_in"
	| "sign_up"
	| "password_reset"
	| "delete_account";

export type AuthAttemptResult =
	| { allowed: true }
	| { allowed: false; retryAt: Date };

/** The form of an email address the per-email bucket is keyed on. */
export function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

/**
 * The requesting client's IP. Vercel sets `x-real-ip` itself, so a client
 * cannot choose its own bucket by forging a header; off Vercel (local dev)
 * there is no such header and every request shares one bucket.
 */
function clientIp(request: Request): string {
	return ipAddress(request) ?? "unknown";
}

/** Hashed so the table never holds a raw IP address or email. */
function bucketKey(kind: AuthAttemptKind, bucket: string): string {
	return createHash("sha256").update(`${kind}:${bucket}`).digest("hex");
}

/**
 * Counts one attempt against `key`, or reports when its window lifts.
 *
 * One statement for the same reason as `consumeDailyQuota`: a read-then-write
 * would let a burst of concurrent attempts all read the same count and all
 * pass. The upsert either starts a fresh window (the stored one has expired)
 * or increments inside the current one, and the `setWhere` refuses the update
 * once the window is full — so a row comes back only when the attempt fit.
 * SQLite evaluates every `SET` expression against the row as it was, so the
 * two `CASE`s agree on whether the window expired.
 */
async function hit(
	key: string,
	limit: number,
	now: number,
): Promise<AuthAttemptResult> {
	const expiredBefore = now - AUTH_RATE_LIMITS.windowMs;
	const expired = sql`${authRateLimit.windowStart} <= ${expiredBefore}`;

	const [row] = await db
		.insert(authRateLimit)
		.values({ key, windowStart: now, count: 1 })
		.onConflictDoUpdate({
			target: authRateLimit.key,
			set: {
				count: sql`CASE WHEN ${expired} THEN 1 ELSE ${authRateLimit.count} + 1 END`,
				windowStart: sql`CASE WHEN ${expired} THEN ${now} ELSE ${authRateLimit.windowStart} END`,
			},
			setWhere: or(expired, lt(authRateLimit.count, limit)),
		})
		.returning({ count: authRateLimit.count });

	if (row) return { allowed: true };

	const current = await db.query.authRateLimit.findFirst({
		where: eq(authRateLimit.key, key),
	});
	const windowStart = current?.windowStart ?? now;
	return {
		allowed: false,
		retryAt: new Date(windowStart + AUTH_RATE_LIMITS.windowMs),
	};
}

/**
 * Counts one `kind` attempt from this request's IP for `email`, and reports
 * whether it may go ahead.
 *
 * Call it after the form's own required-field checks (an empty submit is not
 * a guess) and before better-auth, on every attempt — success included, since
 * whether a guess was right is exactly what an attacker is asking.
 *
 * The IP bucket is checked first and a refusal there stops before the email
 * bucket is touched, so a flood from one client cannot also exhaust the
 * buckets of the accounts it names.
 */
export async function consumeAuthAttempt(
	request: Request,
	kind: AuthAttemptKind,
	email: string,
	{ now = new Date() }: { now?: Date } = {},
): Promise<AuthAttemptResult> {
	const nowMs = now.getTime();

	const byIp = await hit(
		bucketKey(kind, `ip:${clientIp(request)}`),
		AUTH_RATE_LIMITS.perIp,
		nowMs,
	);
	if (!byIp.allowed) return byIp;

	// After the IP check, so a flood that bucket already refuses does not also
	// pay for a sweep on every request.
	await sweepExpiredWindows(nowMs);

	return hit(
		bucketKey(kind, `email:${normalizeEmail(email)}`),
		AUTH_RATE_LIMITS.perEmail,
		nowMs,
	);
}

/**
 * Drops rows whose window has passed. Housekeeping, not correctness — `hit`
 * already treats an expired row as a fresh window — run on the write path so
 * the table stays at the attempts of the last few minutes without a scheduled
 * job. Not scoped to a user: no row here has one (see the schema).
 */
async function sweepExpiredWindows(now: number): Promise<void> {
	await db
		.delete(authRateLimit)
		.where(lte(authRateLimit.windowStart, now - AUTH_RATE_LIMITS.windowMs));
}

/** "Too many attempts…", with when to try again, for a refused attempt. */
export function authRateLimitMessage(
	result: Extract<AuthAttemptResult, { allowed: false }>,
	now: Date = new Date(),
): string {
	const minutes = Math.ceil(
		(result.retryAt.getTime() - now.getTime()) / 60_000,
	);
	const when = minutes <= 1 ? "in a minute" : `in about ${minutes} minutes`;
	return `Too many attempts. Try again ${when}.`;
}

/** The action response for a refused attempt: the form's `{ error }`, as a 429. */
export function authRateLimitedResponse(
	result: Extract<AuthAttemptResult, { allowed: false }>,
	now: Date = new Date(),
) {
	return data({ error: authRateLimitMessage(result, now) }, { status: 429 });
}
