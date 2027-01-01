import { Link, redirect } from "react-router";
import { AuthForm } from "~/components/auth/auth-form";
import { AuthPaper } from "~/components/auth/auth-paper";
import { auth } from "~/lib/auth.server";
import { readAuthRefusal, refuse } from "~/lib/auth-error.server";
import { findFieldErrors, readAuthField } from "~/lib/auth-fields";
import {
	authRateLimitedResponse,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";
import { isDemoEmail, withDemoEnded } from "~/lib/demo.server";
import { readFormData } from "~/lib/form-data.server";

import type { Route } from "./+types/register";

export function meta() {
	return [{ title: "Create an account · Receipts Scanner" }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await readFormData(request);
	const fields = findFieldErrors("register", formData);
	if (fields) return refuse({ fields }, 400);
	const name = readAuthField(formData, "name");
	const email = readAuthField(formData, "email");
	const password = readAuthField(formData, "password");

	const attempt = await consumeAuthAttempt(request, "sign_up", email);
	if (!attempt.allowed) {
		return authRateLimitedResponse(attempt);
	}

	if (isDemoEmail(email)) {
		return refuse({ fields: { email: "Use a different email" } }, 422);
	}

	try {
		// Better Auth signs the new account in, so `headers` carries its session
		// cookies.
		const { headers } = await auth.api.signUpEmail({
			body: { name, email, password },
			headers: request.headers,
			returnHeaders: true,
		});
		return redirect("/dashboard", {
			headers: await withDemoEnded(headers),
		});
	} catch (error) {
		const refusal = readAuthRefusal(
			error,
			"Couldn't create your account. Try again in a moment.",
		);
		if (refusal) return refuse(refusal.answer, refusal.status);
		throw error;
	}
}

export default function Register({ actionData }: Route.ComponentProps) {
	return (
		<AuthPaper title="Create an account" hasBarcode={false}>
			<AuthForm
				kind="register"
				answer={actionData}
				button="Create account"
				pendingButton="Creating account…"
			>
				{/* A new tab, so what's typed in the form isn't lost. */}
				<p className="mt-4 text-pretty text-[0.9375rem] leading-5">
					See what we keep and who handles it in{" "}
					<Link to="/privacy" target="_blank" className="pass-way">
						Privacy
						<span className="sr-only"> (opens in a new tab)</span>
					</Link>
					.
				</p>
			</AuthForm>
		</AuthPaper>
	);
}
