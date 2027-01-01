import { Link, redirect } from "react-router";
import { AuthForm } from "~/components/auth/auth-form";
import { AUTH_SECOND_BUTTON, AuthPaper } from "~/components/auth/auth-paper";
import { auth } from "~/lib/auth.server";
import { readAuthRefusal, refuse } from "~/lib/auth-error.server";
import { findFieldErrors, readAuthField } from "~/lib/auth-fields";
import {
	authRateLimitedResponse,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";
import { withDemoEnded } from "~/lib/demo.server";
import { readFormData } from "~/lib/form-data.server";

import type { Route } from "./+types/login";

export function meta() {
	return [{ title: "Sign in · Receipts Scanner" }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await readFormData(request);
	const fields = findFieldErrors("login", formData);
	if (fields) return refuse({ fields }, 400);
	const email = readAuthField(formData, "email");
	const password = readAuthField(formData, "password");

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
		return redirect("/dashboard", {
			headers: await withDemoEnded(headers),
		});
	} catch (error) {
		const refusal = readAuthRefusal(
			error,
			"Couldn't sign you in. Try again in a moment.",
		);
		if (refusal) return refuse(refusal.answer, refusal.status);
		throw error;
	}
}

export default function Login({ actionData }: Route.ComponentProps) {
	return (
		<AuthPaper title="Sign in">
			<AuthForm
				kind="login"
				answer={actionData}
				button="Sign in"
				pendingButton="Signing in…"
			/>
			<Link to="/forgot-password" className={`btn ${AUTH_SECOND_BUTTON}`}>
				Forgot password?
			</Link>
		</AuthPaper>
	);
}
