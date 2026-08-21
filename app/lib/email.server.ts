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
	if (resend) {
		try {
			const result = await resend.emails.send({
				from: FROM_EMAIL,
				to: [to],
				subject: "Reset your password - Receipts Scanner",
				text: `Click the link to reset your password: ${url}`,
				html: `<p>Click the link to reset your password: <a href="${url}">${url}</a></p>`,
			});
		} catch (e) {
			throw e;
		}
	} else if (process.env.NODE_ENV !== "production") {
		console.log("[Dev] Password reset link for", to, ":", url);
	}
}
