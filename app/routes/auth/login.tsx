import { APIError } from "better-auth/api";
import { useEffect, useState } from "react";
import {
	data,
	Form,
	Link,
	redirect,
	useNavigation,
	useSearchParams,
} from "react-router";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { Toast } from "~/components/ui/toast";
import { auth } from "~/lib/auth.server";
import {
	authRateLimitedResponse,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";

import type { Route } from "./+types/login";

export async function action({ request }: Route.ActionArgs) {
	const formData = await request.formData();
	const email = formData.get("email");
	const password = formData.get("password");

	if (
		typeof email !== "string" ||
		!email ||
		typeof password !== "string" ||
		!password
	) {
		return data({ error: "Email and password are required" }, { status: 400 });
	}

	const attempt = await consumeAuthAttempt(request, "sign_in", email);
	if (!attempt.allowed) {
		return authRateLimitedResponse(attempt);
	}

	try {
		const { headers } = await auth.api.signInEmail({
			body: { email, password },
			headers: request.headers,
			returnHeaders: true,
		});
		// `headers` carries the session cookies; they have to ride on the
		// redirect, or /dashboard's loader sees no session and bounces back here.
		return redirect("/dashboard", { headers });
	} catch (error) {
		if (error instanceof APIError) {
			return data(
				{ error: error.body?.message ?? "Failed to sign in" },
				{ status: error.statusCode },
			);
		}
		throw error;
	}
}

export default function Login({ actionData }: Route.ComponentProps) {
	const [searchParams, setSearchParams] = useSearchParams();
	const navigation = useNavigation();
	// "loading" too: after a successful sign-in the action's redirect keeps
	// the button busy until /dashboard has loaded.
	const isSubmitting =
		navigation.state !== "idle" && navigation.formMethod === "POST";
	// Captured into state once rather than read from `searchParams` on every
	// render — the effect below strips `?reset=success` right back off the URL,
	// and left in place it would reappear on a plain refresh.
	const [resetSuccess, setResetSuccess] = useState(
		() => searchParams.get("reset") === "success",
	);
	// Runs once, off the URL this route mounted with.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (searchParams.has("reset")) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("reset");
					return next;
				},
				{ replace: true },
			);
		}
	}, []);

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			{resetSuccess && (
				<Toast tone="success" onDismiss={() => setResetSuccess(false)}>
					Your password has been reset. Sign in with your new password.
				</Toast>
			)}
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Sign in</h1>
					<p className="text-base-content/70">
						Sign in to your Receipts Scanner account
					</p>

					<Form method="post" className="space-y-4">
						{actionData?.error && (
							<Banner
								tone="danger"
								icon={<XCircleIcon aria-hidden className="h-5 w-5" />}
								title={actionData.error}
								className="w-fit max-w-full"
							/>
						)}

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
								className="input input-bordered w-full"
								required
								autoComplete="current-password"
							/>
							<div>
								<Link
									to="/forgot-password"
									className="link link-hover text-sm text-base-content/70"
								>
									Forgot password?
								</Link>
							</div>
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
									"Sign in"
								)}
							</button>
							<Link to="/register" className="btn btn-ghost w-full text-center">
								Don&apos;t have an account? Sign up
							</Link>
						</div>
					</Form>
				</div>
			</div>
		</div>
	);
}
