import { data, Link, redirect } from "react-router";
import { AuthForm, useAuthPending } from "~/components/auth/auth-form";
import { auth } from "~/lib/auth.server";
import { readAuthRefusal } from "~/lib/auth-error.server";
import {
	authRateLimitedResponse,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";
import { isDemoEmail, withDemoEnded } from "~/lib/demo.server";
import { readFormData } from "~/lib/form-data.server";

import type { Route } from "./+types/register";

export function meta() {
	return [{ title: "Create account · Receipts Scanner" }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await readFormData(request);
	const name = formData.get("name");
	const email = formData.get("email");
	const password = formData.get("password");

	if (
		typeof name !== "string" ||
		!name ||
		typeof email !== "string" ||
		!email ||
		typeof password !== "string" ||
		!password
	) {
		return data(
			{ error: "Enter your name, email and password" },
			{ status: 400 },
		);
	}

	const attempt = await consumeAuthAttempt(request, "sign_up", email);
	if (!attempt.allowed) {
		return authRateLimitedResponse(attempt);
	}

	if (isDemoEmail(email)) {
		return data(
			{ error: "Couldn't create your account. Use a different email." },
			{ status: 422 },
		);
	}

	try {
		// better-auth enforces the 8-character minimum itself (the input's
		// `minLength` is the same rule, client-side) and signs the new account
		// in, so `headers` carries its session cookies.
		const { headers } = await auth.api.signUpEmail({
			body: { name, email, password },
			headers: request.headers,
			returnHeaders: true,
		});
		return redirect("/dashboard", {
			headers: await withDemoEnded(headers),
		});
	} catch (error) {
		const refusal = readAuthRefusal(error, "Couldn't create your account");
		if (refusal) {
			return data({ error: refusal.message }, { status: refusal.status });
		}
		throw error;
	}
}

/** Emptied after a failed attempt; the name and email stay as typed. */
const CLEAR_ON_FAILURE = ["password"] as const;

export default function Register({ actionData }: Route.ComponentProps) {
	const isSubmitting = useAuthPending();

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Create account</h1>
					<p className="text-base-content/70">
						Create your Receipts Scanner account
					</p>

					<AuthForm
						result={actionData}
						pending={isSubmitting}
						clearFields={CLEAR_ON_FAILURE}
						focusField="password"
					>
						<div className="flex flex-col gap-2">
							<label
								className="font-medium text-sm text-base-content"
								htmlFor="name"
							>
								Name
							</label>
							<input
								id="name"
								name="name"
								type="text"
								placeholder="Your name"
								className="input input-bordered w-full"
								required
								autoComplete="name"
							/>
						</div>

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

						<div className="flex flex-col gap-2">
							<label
								className="font-medium text-sm text-base-content"
								htmlFor="password"
							>
								Password
							</label>
							<input
								id="password"
								name="password"
								type="password"
								placeholder="Min. 8 characters"
								className="input input-bordered w-full"
								required
								minLength={8}
								autoComplete="new-password"
							/>
						</div>

						{/* A new tab, so what's typed in the form isn't lost. */}
						<p className="text-pretty text-base-content/70 text-sm">
							See what we keep and who handles it in{" "}
							<Link
								to="/privacy"
								target="_blank"
								className="focus-ring text-link text-primary-ink"
							>
								Privacy
								<span className="sr-only"> (opens in a new tab)</span>
							</Link>
							.
						</p>

						<div className="card-actions mt-6 flex flex-col gap-2">
							<button
								type="submit"
								className="btn btn-primary w-full"
								disabled={isSubmitting}
							>
								{isSubmitting ? (
									<span className="loading loading-spinner loading-sm" />
								) : (
									"Create account"
								)}
							</button>
							<Link to="/login" className="btn btn-ghost w-full text-center">
								Already have an account? Sign in
							</Link>
						</div>
					</AuthForm>
				</div>
			</div>
		</div>
	);
}
