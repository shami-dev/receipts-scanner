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
	},
});
