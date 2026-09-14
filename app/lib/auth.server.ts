import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "../../db";
import "./env.server";
import { sendResetEmail } from "./email.server";

export const auth = betterAuth({
	basePath: "/api/auth",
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
		// Every navigation calls `requireUser` at least twice (the app layout,
		// then the page route) and each call is a DB round trip to a remote
		// Turso database without this — a signed cookie of the session lets
		// both reads (and the next several requests) skip it entirely.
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
