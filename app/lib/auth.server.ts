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
		onPasswordReset: async ({ user }) => {
			// Optional: log or run side effects after password reset
			console.log(`Password reset completed for ${user.email}`);
		},
	},
	session: {
		expiresIn: 60 * 60 * 12,
		disableSessionRefresh: true,
	},
});
