import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { authClient } from "~/lib/auth-client";

export default function ResetPassword() {
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const token = searchParams.get("token");
	const errorParam = searchParams.get("error");

	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(false);

	const { data: session, isPending } = authClient.useSession();

	if (isPending) {
		return (
			<div className="flex min-h-screen items-center justify-center">
				<span className="loading loading-spinner loading-lg" />
			</div>
		);
	}

	if (session) {
		navigate("/dashboard", { replace: true });
		return null;
	}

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

	async function handleSubmit(e: React.SyntheticEvent) {
		e.preventDefault();
		setError(null);

		if (newPassword !== confirmPassword) {
			setError("Passwords do not match");
			return;
		}

		if (newPassword.length < 8) {
			setError("Password must be at least 8 characters");
			return;
		}

		if (!token) {
			setError("Missing reset token. Use the link from your email.");
			return;
		}

		setIsLoading(true);

		const { error: resetError } = await authClient.resetPassword({
			newPassword,
			token,
		});

		setIsLoading(false);

		if (resetError) {
			setError(resetError.message ?? "Failed to reset password");
			return;
		}

		navigate("/login?reset=success", { replace: true });
	}

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Set new password</h1>
					<p className="text-base-content/70">Enter your new password below.</p>

					<form onSubmit={handleSubmit} className="space-y-4">
						{error && (
							<Banner
								tone="danger"
								icon={<XCircleIcon aria-hidden className="h-5 w-5" />}
								title={error}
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
								type="password"
								placeholder="Min. 8 characters"
								className="input input-bordered w-full"
								value={newPassword}
								onChange={(e) => setNewPassword(e.target.value)}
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
								type="password"
								placeholder="Confirm your password"
								className="input input-bordered w-full"
								value={confirmPassword}
								onChange={(e) => setConfirmPassword(e.target.value)}
								required
								minLength={8}
								autoComplete="new-password"
							/>
						</div>

						<div className="card-actions mt-6 flex flex-col gap-2">
							<button
								type="submit"
								className="btn btn-primary w-full"
								disabled={isLoading}
							>
								{isLoading ? (
									<span className="loading loading-spinner loading-sm" />
								) : (
									"Reset password"
								)}
							</button>
							<Link to="/login" className="btn btn-ghost w-full text-center">
								Back to Sign in
							</Link>
						</div>
					</form>
				</div>
			</div>
		</div>
	);
}
