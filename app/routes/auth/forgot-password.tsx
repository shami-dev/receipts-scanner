import { data, Link, redirect, useSearchParams } from "react-router";
import { AuthForm, useAuthPending } from "~/components/auth/auth-form";
import { auth, withResetOrigin } from "~/lib/auth.server";
import { readAuthRefusal } from "~/lib/auth-error.server";
import {
	authRateLimitedResponse,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";
import { isDemoEmail } from "~/lib/demo.server";
import { resetOrigin } from "~/lib/env.server";
import { readFormData } from "~/lib/form-data.server";
import { RESET_PASSWORD_PATH } from "~/lib/reset-link";

import type { Route } from "./+types/forgot-password";

export function meta() {
	return [{ title: "Forgot password · Receipts Scanner" }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await readFormData(request);
	const email = formData.get("email");

	if (typeof email !== "string" || !email) {
		return data({ error: "Enter your email" }, { status: 400 });
	}

	const attempt = await consumeAuthAttempt(request, "password_reset", email);
	if (!attempt.allowed) {
		return authRateLimitedResponse(attempt);
	}

	// Nobody can own the sample account; the usual answer, with nothing sent.
	if (isDemoEmail(email)) {
		return redirect("/forgot-password?submitted=1");
	}

	// Same answer whether or not an account exists, so a deployment with no
	// trustworthy origin logs it and sends nothing rather than telling the
	// visitor.
	const origin = resetOrigin(request);
	if (!origin) {
		console.error(
			"Password reset not sent: set BETTER_AUTH_URL to this deployment's origin.",
		);
		return redirect("/forgot-password?submitted=1");
	}

	try {
		await withResetOrigin(origin, () =>
			auth.api.requestPasswordReset({
				body: { email, redirectTo: RESET_PASSWORD_PATH },
				headers: request.headers,
			}),
		);
	} catch (error) {
		const refusal = readAuthRefusal(error, "Couldn't send the reset link");
		if (refusal) {
			return data({ error: refusal.message }, { status: 400 });
		}
		throw error;
	}

	return redirect("/forgot-password?submitted=1");
}

export default function ForgotPassword({ actionData }: Route.ComponentProps) {
	const [searchParams] = useSearchParams();
	const isSubmitting = useAuthPending();

	if (searchParams.get("submitted") === "1") {
		return (
			<div className="flex min-h-screen items-center justify-center p-4">
				<div className="card w-full max-w-md bg-base-100 shadow-xl">
					<div className="card-body">
						<h1 className="card-title text-2xl">Check your email</h1>
						<p className="text-base-content/70">
							If an account exists for this email, we&apos;ve sent a link to
							reset your password.
						</p>
						<div className="card-actions mt-6 flex flex-col gap-2">
							<Link to="/login" className="btn btn-primary w-full text-center">
								Back to sign in
							</Link>
						</div>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Forgot password</h1>
					<p className="text-base-content/70">
						Enter your email and we&apos;ll send you a link to reset your
						password.
					</p>

					<AuthForm
						result={actionData}
						pending={isSubmitting}
						focusField="email"
					>
						<div className="flex flex-col gap-2">
							<label
								className="font-medium text-sm text-base-content"
								htmlFor="email"
							>
								Email
							</label>
							<input
								id="email"
								name="email"
								type="email"
								placeholder="you@example.com"
								className="input input-bordered w-full"
								required
								autoComplete="email"
							/>
						</div>

						<div className="card-actions mt-6 flex flex-col gap-2">
							<button
								type="submit"
								className="btn btn-primary w-full"
								disabled={isSubmitting}
							>
								{isSubmitting ? (
									<span className="loading loading-spinner loading-sm" />
								) : (
									"Send reset link"
								)}
							</button>
							<Link to="/login" className="btn btn-ghost w-full text-center">
								Back to sign in
							</Link>
						</div>
					</AuthForm>
				</div>
			</div>
		</div>
	);
}
