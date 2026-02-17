import { Resend } from "resend";

const resendApiKey = process.env.RESEND_API_KEY;
const resend = resendApiKey ? new Resend(resendApiKey) : null;

const FROM_EMAIL = process.env.RESEND_FROM_EMAIL ?? "onboarding@resend.dev";

/**
 * Sends a password reset email. Uses Resend when RESEND_API_KEY is set;
 * in development without a key, logs the reset link to the console.
 */
export async function sendResetEmail({
	to,
	url,
}: {
	to: string;
	url: string;
}): Promise<void> {
	// #region agent log
	const hasResend = !!resend;
	const nodeEnv = process.env.NODE_ENV;
	const branch = hasResend
		? "resend"
		: nodeEnv !== "production"
			? "dev_console"
			: "production_skip";
	fetch("http://127.0.0.1:7242/ingest/5feb5e7d-725b-460e-b66d-754202207419", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			hypothesisId: "H1,H2,H5",
			location: "email.server.ts:sendResetEmail",
			message: "sendResetEmail entry",
			data: { hasResend, nodeEnv, branch, hasFromEmail: !!FROM_EMAIL },
			timestamp: Date.now(),
		}),
	}).catch(() => {});
	if (nodeEnv === "production")
		console.log("[password-reset] sendResetEmail", { hasResend, branch });
	// #endregion
	if (resend) {
		try {
			const result = await resend.emails.send({
				from: FROM_EMAIL,
				to: [to],
				subject: "Reset your password - Receipts Scanner",
				text: `Click the link to reset your password: ${url}`,
				html: `<p>Click the link to reset your password: <a href="${url}">${url}</a></p>`,
			});
			// #region agent log
			fetch(
				"http://127.0.0.1:7242/ingest/5feb5e7d-725b-460e-b66d-754202207419",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						hypothesisId: "H3,H4",
						location: "email.server.ts:resend.send",
						message: "resend.emails.send result",
						data: {
							hasData: !!result?.data,
							hasError: !!result?.error,
							errorCode: result?.error?.message,
						},
						timestamp: Date.now(),
					}),
				},
			).catch(() => {});
			if (process.env.NODE_ENV === "production")
				console.log("[password-reset] resend.emails.send result", {
					hasData: !!result?.data,
					hasError: !!result?.error,
					errorMessage: result?.error?.message,
				});
			// #endregion
		} catch (e) {
			// #region agent log
			fetch(
				"http://127.0.0.1:7242/ingest/5feb5e7d-725b-460e-b66d-754202207419",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						hypothesisId: "H3,H4",
						location: "email.server.ts:resend.send",
						message: "resend.emails.send threw",
						data: { name: (e as Error)?.name, message: (e as Error)?.message },
						timestamp: Date.now(),
					}),
				},
			).catch(() => {});
			if (process.env.NODE_ENV === "production")
				console.error(
					"[password-reset] resend.emails.send threw",
					(e as Error)?.message,
				);
			// #endregion
			throw e;
		}
	} else if (process.env.NODE_ENV !== "production") {
		console.log("[Dev] Password reset link for", to, ":", url);
	}
}
