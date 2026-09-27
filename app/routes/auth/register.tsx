import { APIError } from "better-auth/api";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { auth } from "~/lib/auth.server";
import {
	authRateLimitedResponse,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";

import type { Route } from "./+types/register";

export function meta() {
	return [{ title: "Create account · Receipts Scanner" }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await request.formData();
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

	try {
		// better-auth enforces the 8-character minimum itself (the input's
		// `minLength` is the same rule, client-side) and signs the new account
		// in, so `headers` carries its session cookies.
		const { headers } = await auth.api.signUpEmail({
			body: { name, email, password },
			headers: request.headers,
			returnHeaders: true,
		});
		return redirect("/dashboard", { headers });
	} catch (error) {
		if (error instanceof APIError) {
			return data(
				{ error: error.body?.message ?? "Couldn't create your account" },
				{ status: error.statusCode },
			);
		}
		throw error;
	}
}

export default function Register({ actionData }: Route.ComponentProps) {
	const navigation = useNavigation();
	// "loading" too: after a successful sign-up the action's redirect keeps
	// the button busy until /dashboard has loaded.
	const isSubmitting =
		navigation.state !== "idle" && navigation.formMethod === "POST";

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Create account</h1>
					<p className="text-base-content/70">
						Create your Receipts Scanner account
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
					</Form>
				</div>
			</div>
		</div>
	);
}
