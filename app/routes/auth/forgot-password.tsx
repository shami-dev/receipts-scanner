import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { authClient } from "~/lib/auth-client";

export default function ForgotPassword() {
	const navigate = useNavigate();
	const [email, setEmail] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [submitted, setSubmitted] = useState(false);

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

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		setIsLoading(true);

		await authClient.requestPasswordReset({
			email,
			redirectTo: "/reset-password",
		});

		setIsLoading(false);
		setSubmitted(true);
	}

	if (submitted) {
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
					<h1 className="card-title text-2xl">Forgot password</h1>
					<p className="text-base-content/70">
						Enter your email and we&apos;ll send you a link to reset your
						password.
					</p>

					<form onSubmit={handleSubmit} className="space-y-4">
						<div className="form-control">
							<label className="label" htmlFor="email">
								<span className="font-medium text-sm text-base-content">
									Email
								</span>
							</label>
							<input
								id="email"
								type="email"
								placeholder="you@example.com"
								className="input input-bordered w-full"
								value={email}
								onChange={(e) => setEmail(e.target.value)}
								required
								autoComplete="email"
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
									"Send reset link"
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
