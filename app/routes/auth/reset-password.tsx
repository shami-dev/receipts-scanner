import { data, Link, useSearchParams } from "react-router";
import { AuthForm, useAuthPending } from "~/components/auth/auth-form";
import { auth } from "~/lib/auth.server";
import { readAuthRefusal } from "~/lib/auth-error.server";
import { redirectWithToast } from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";

import type { Route } from "./+types/reset-password";

export function meta() {
	return [{ title: "Reset password · Receipts Scanner" }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await readFormData(request);
	const newPassword = formData.get("newPassword");
	const confirmPassword = formData.get("confirmPassword");
	const token = formData.get("token");

	if (typeof newPassword !== "string" || typeof confirmPassword !== "string") {
		return data({ error: "Missing password" }, { status: 400 });
	}

	if (newPassword !== confirmPassword) {
		return data({ error: "Passwords don't match" }, { status: 400 });
	}

	if (newPassword.length < 8) {
		return data(
			{ error: "Password must be at least 8 characters" },
			{ status: 400 },
		);
	}

	if (typeof token !== "string" || !token) {
		return data(
			{ error: "Missing reset link. Use the one from your email." },
			{ status: 400 },
		);
	}

	try {
		await auth.api.resetPassword({
			body: { newPassword, token },
			headers: request.headers,
		});
	} catch (error) {
		const refusal = readAuthRefusal(error, "Couldn't reset your password");
		if (refusal) {
			return data({ error: refusal.message }, { status: 400 });
		}
		throw error;
	}

	return redirectWithToast("/login", {
		tone: "success",
		picture: "saved",
		title: "Password reset",
		text: "Sign in with your new password.",
	});
}

/** Both emptied after a failed attempt, so neither is left half-typed. */
const CLEAR_ON_FAILURE = ["newPassword", "confirmPassword"] as const;

export default function ResetPassword({ actionData }: Route.ComponentProps) {
	const [searchParams] = useSearchParams();
	const token = searchParams.get("token");
	const errorParam = searchParams.get("error");
	const isSubmitting = useAuthPending();

	if (errorParam === "INVALID_TOKEN") {
		return (
			<div className="flex min-h-screen items-center justify-center p-4">
				<div className="card w-full max-w-md bg-base-100 shadow-xl">
					<div className="card-body">
						<h1 className="card-title text-2xl">Link invalid or expired</h1>
						<p className="text-base-content/70">
							This reset link is invalid or has expired. Request a new one
							below.
						</p>
						<div className="card-actions mt-6 flex flex-col gap-2">
							<Link
								to="/forgot-password"
								className="btn btn-primary w-full text-center"
							>
								Request new reset link
							</Link>
							<Link to="/login" className="btn btn-ghost w-full text-center">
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
					<h1 className="card-title text-2xl">Set new password</h1>
					<p className="text-base-content/70">Enter your new password below.</p>

					<AuthForm
						result={actionData}
						pending={isSubmitting}
						clearFields={CLEAR_ON_FAILURE}
						focusField="newPassword"
					>
						<input type="hidden" name="token" value={token ?? ""} />

						<div className="flex flex-col gap-2">
							<label
								className="font-medium text-sm text-base-content"
								htmlFor="newPassword"
							>
								New password
							</label>
							<input
								id="newPassword"
								name="newPassword"
								type="password"
								placeholder="Min. 8 characters"
								className="input input-bordered w-full"
								required
								minLength={8}
								autoComplete="new-password"
							/>
						</div>

						<div className="flex flex-col gap-2">
							<label
								className="font-medium text-sm text-base-content"
								htmlFor="confirmPassword"
							>
								Confirm password
							</label>
							<input
								id="confirmPassword"
								name="confirmPassword"
								type="password"
								placeholder="Confirm your password"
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
									"Reset password"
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
