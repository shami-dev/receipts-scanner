import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { authClient } from "~/lib/auth-client";

export default function Login() {
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const resetSuccess = searchParams.get("reset") === "success";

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
		setError(null);
		setIsLoading(true);

		const { data, error: signInError } = await authClient.signIn.email({
			email,
			password,
			callbackURL: "/dashboard",
		});

		setIsLoading(false);

		if (signInError) {
			setError(signInError.message ?? "Failed to sign in");
			return;
		}

		if (data) {
			window.location.href = "/dashboard";
		}
	}

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Sign in</h1>
					<p className="text-base-content/70">
						Sign in to your Receipts Scanner account
					</p>

					<form onSubmit={handleSubmit} className="space-y-4">
						{resetSuccess && (
							<div className="alert alert-success">
								<span>Your password has been reset. Sign in with your new password.</span>
							</div>
						)}
						{error && (
							<div className="alert alert-error">
								<span>{error}</span>
							</div>
						)}

						<div className="form-control">
							<label className="label" htmlFor="email">
								<span className="label-text">Email</span>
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

						<div className="form-control">
							<label className="label" htmlFor="password">
								<span className="label-text">Password</span>
							</label>
							<input
								id="password"
								type="password"
								className="input input-bordered w-full"
								value={password}
								onChange={(e) => setPassword(e.target.value)}
								required
								autoComplete="current-password"
							/>
							<div className="label">
								<Link
									to="/forgot-password"
									className="label-text-alt link link-hover"
								>
									Forgot password?
								</Link>
							</div>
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
									"Sign in"
								)}
							</button>
							<Link to="/register" className="btn btn-ghost w-full text-center">
								Don&apos;t have an account? Sign up
							</Link>
						</div>
					</form>
				</div>
			</div>
		</div>
	);
}
