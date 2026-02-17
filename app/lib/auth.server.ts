import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "../../db";
import { sendResetEmail } from "./email.server";

export const auth = betterAuth({
	basePath: "/api/auth",
	database: drizzleAdapter(db, { provider: "sqlite" }),
	emailAndPassword: {
		enabled: true,
		sendResetPassword: async ({ user, url }) => {
			// #region agent log
			fetch(
				"http://127.0.0.1:7242/ingest/5feb5e7d-725b-460e-b66d-754202207419",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						hypothesisId: "H1",
						location: "auth.server.ts:sendResetPassword",
						message: "sendResetPassword called",
						data: { hasUser: !!user, hasUrl: !!url },
						timestamp: Date.now(),
					}),
				},
			).catch(() => {});
			// #endregion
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
