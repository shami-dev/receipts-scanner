import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "../../db";
import "./env.server";
import { sendResetEmail } from "./email.server";
import { resetPasswordLink } from "./reset-link";

// The origin to put in a reset email, handed from the route that asked for it
// to `sendResetPassword` below: Better Auth calls that back with no request to
// read an origin from, since the route calls `auth.api.*` directly.
const resetOrigin = new AsyncLocalStorage<string>();

export function withResetOrigin<T>(
	origin: string,
	run: () => Promise<T>,
): Promise<T> {
	return resetOrigin.run(origin, run);
}

export const auth = betterAuth({
	basePath: "/api/auth",
	// Sign in, sign up, sign out and both password-reset steps run through route
	// actions calling `auth.api.*`, and nothing calls these endpoints over HTTP
	// any more. Sign in, sign up and the reset request are where the attempt
	// limits in `auth-rate-limit.server.ts` live (setting the new password is
	// gated by the emailed token instead); left open under `/api/auth/*`, the
	// same endpoints would be a way around those limits, so the HTTP router
	// answers 404 for all of them. This only affects the router — `auth.api.*`
	// calls are unaffected — and `/reset-password/:token`, the link in the
	// reset email, is a different path and stays open.
	disabledPaths: [
		"/sign-in/email",
		"/sign-up/email",
		"/sign-out",
		"/request-password-reset",
		"/reset-password",
	],
	database: drizzleAdapter(db, { provider: "sqlite" }),
	emailAndPassword: {
		enabled: true,
		sendResetPassword: async ({ user, token }) => {
			const origin = resetOrigin.getStore();
			if (!origin) {
				throw new Error("Reset email requested outside withResetOrigin");
			}
			await sendResetEmail({
				to: user.email,
				url: resetPasswordLink(origin, token),
			});
		},
		onPasswordReset: async () => {
			// Hook point for post-reset side effects (audit log, notification).
		},
	},
	session: {
		expiresIn: 60 * 60 * 12,
		disableSessionRefresh: true,
		// Every request to an app page looks the session up once (the app
		// layout's `requireUserMiddleware`), and a client navigation that
		// submits then revalidates is two requests — each a DB round trip to a
		// remote Turso database without this. A signed cookie of the session
		// lets those reads (and the next several requests) skip it entirely.
		//
		// The price is up to `maxAge` seconds of lag when a session is revoked
		// from anywhere but the browser holding it. Sign-out clears this cookie
		// directly. Deleting an account does too, but another device signed in
		// to it stays signed in for that long: there is nothing left for it to
		// read, and rows it tries to add have no user to belong to. A future
		// feature that revokes sessions another way (an admin ban, "sign out
		// other devices", invalidating every session on password reset) must
		// account for the lag as well.
		cookieCache: {
			enabled: true,
			maxAge: 60,
		},
	},
});
