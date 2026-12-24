import { eq } from "drizzle-orm";
import { db, schema } from "../../db";
import { normalizeEmail } from "./auth-rate-limit.server";
import type { SessionUser } from "./context";
import { demoCookie } from "./cookies.server";

/**
 * The read-only demo: one shared account of invented receipts that anyone can
 * open without signing in.
 *
 * A demo visitor has no session. A cookie only says "show me the sample
 * account", so everything that asks Better Auth for a session (the upload
 * pre-flight, the auth pages) treats them as the guest they are, and the pages
 * reached through `requireUser` see this user instead. `requireUser` is also
 * what refuses every write on their behalf.
 */

/**
 * The sample account. It has no `account` row, so there is no password to sign
 * in with. Its address can't receive mail (`.invalid`), and the password reset
 * and sign-up actions both turn it away; see `isDemoEmail`.
 */
export const DEMO_USER: SessionUser = {
	id: "demo",
	name: "Sample receipts",
	email: "demo@receipts-scanner.invalid",
	emailVerified: false,
	image: null,
	createdAt: new Date(0),
	updatedAt: new Date(0),
};

export function isDemoUser(user: { id: string }): boolean {
	return user.id === DEMO_USER.id;
}

/**
 * Whether someone typed the sample account's address into an auth form. The
 * address is public, so without this anyone could have reset emails sent to it
 * (each one counts against the sending quota), or register it on a deployment
 * where the sample account isn't loaded yet.
 */
export function isDemoEmail(email: string): boolean {
	return normalizeEmail(email) === DEMO_USER.email;
}

/**
 * Whether the request carries the demo cookie. Unsigned on purpose: forging it
 * only shows what the public `/demo` link shows.
 */
export async function hasDemoCookie(request: Request): Promise<boolean> {
	return (await demoCookie.parse(request.headers.get("Cookie"))) === true;
}

export function startDemoCookie(): Promise<string> {
	return demoCookie.serialize(true);
}

export function endDemoCookie(): Promise<string> {
	return demoCookie.serialize("", { maxAge: 0 });
}

/**
 * `headers` with the demo cookie expired too. For sign in, sign up and sign
 * out: a session always wins over the cookie, but one left behind would put
 * someone back in the demo once their session ends.
 */
export async function withDemoEnded(headers: Headers): Promise<Headers> {
	const next = new Headers(headers);
	next.append("Set-Cookie", await endDemoCookie());
	return next;
}

/** Whether this deployment's database has the sample account loaded. */
export async function demoIsLoaded(): Promise<boolean> {
	const row = await db.query.user.findFirst({
		columns: { id: true },
		where: eq(schema.user.id, DEMO_USER.id),
	});
	return row !== undefined;
}
