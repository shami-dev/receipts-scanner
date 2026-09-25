import { APIError } from "better-auth/api";
import { data, Form, Link, useNavigation, useSearchParams } from "react-router";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { auth } from "~/lib/auth.server";
import { redirectWithToast } from "~/lib/flash.server";

import type { Route } from "./+types/reset-password";

export function meta() {
	return [{ title: "Reset password · Receipts Scanner" }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await request.formData();
	const newPassword = formData.get("newPassword");
	const confirmPassword = formData.get("confirmPassword");
	const token = formData.get("token");

	if (typeof newPassword !== "string" || typeof confirmPassword !== "string") {
		return data({ error: "Missing password" }, { status: 400 });
	}

	if (newPassword !== confirmPassword) {
		return data({ error: "Passwords do not match" }, { status: 400 });
	}

	if (newPassword.length < 8) {
		return data(
			{ error: "Password must be at least 8 characters" },
			{ status: 400 },
		);
	}

	if (typeof token !== "string" || !token) {
		return data(
			{ error: "Missing reset token. Use the link from your email." },
			{ status: 400 },
		);
	}

	try {
		await auth.api.resetPassword({
			body: { newPassword, token },
			headers: request.headers,
		});
	} catch (error) {
		if (error instanceof APIError) {
			return data(
				{ error: error.body?.message ?? "Failed to reset password" },
				{ status: 400 },
			);
		}
		throw error;
	}

	return redirectWithToast("/login", {
		tone: "success",
		message: "Your password has been reset. Sign in with your new password.",
	});
}

export default function ResetPassword({ actionData }: Route.ComponentProps) {
	const [searchParams] = useSearchParams();
	const token = searchParams.get("token");
	const errorParam = searchParams.get("error");
	const navigation = useNavigation();
	const isSubmitting = navigation.state === "submitting";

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
								Back to Sign in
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

					<Form method="post" className="space-y-4">
						<input type="hidden" name="token" value={token ?? ""} />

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
								Back to Sign in
							</Link>
						</div>
					</Form>
				</div>
			</div>
		</div>
	);
}
