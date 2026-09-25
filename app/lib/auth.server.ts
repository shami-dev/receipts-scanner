import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "../../db";
import "./env.server";
import { sendResetEmail } from "./email.server";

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
		sendResetPassword: async ({ user, url }) => {
			await sendResetEmail({ to: user.email, url });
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
		// This is only safe because nothing today revokes a session out from
		// under its owner except the user's own sign-out, which clears this
		// cookie directly. A future feature that revokes sessions another way
		// (an admin ban, "sign out other devices", invalidating every session
		// on password reset) has up to `maxAge` seconds of lag here and must
		// account for it.
		cookieCache: {
			enabled: true,
			maxAge: 60,
		},
	},
});
