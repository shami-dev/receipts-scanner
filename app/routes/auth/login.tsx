import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { Toast } from "~/components/ui/toast";
import { authClient } from "~/lib/auth-client";

export default function Login() {
	const [searchParams, setSearchParams] = useSearchParams();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(false);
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

	// Redirect when already logged in is handled by auth layout loader (server-side).
	// We avoid client-side useSession() + navigate() to prevent redirect loops.

	async function handleSubmit(e: React.SyntheticEvent) {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		const { data, error: signInError } = await authClient.signIn.email({
			email,
			password,
			callbackURL: "/dashboard",
		});

		if (signInError) {
			setIsLoading(false);
			setError(signInError.message ?? "Failed to sign in");
			return;
		}

		if (data) {
			// Full page redirect so the next request sends the session cookie; avoids loop.
			window.location.replace("/dashboard");
			return;
		}

		// Neither data nor signInError: shouldn't happen, but don't strand the
		// button in a permanent spinner if it does.
		setIsLoading(false);
	}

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
								htmlFor="email"
							>
								Email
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

						<div className="flex flex-col gap-2">
							<label
								className="font-medium text-sm text-base-content"
								htmlFor="password"
							>
								Password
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
