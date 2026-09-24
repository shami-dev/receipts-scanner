import { useState } from "react";
import { Link } from "react-router";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { authClient } from "~/lib/auth-client";

export default function Register() {
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(false);

	// Redirect when already logged in is handled by auth layout loader (server-side).
	// We avoid client-side useSession() + navigate() to prevent redirect loops.

	async function handleSubmit(e: React.SyntheticEvent) {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		const { data, error: signUpError } = await authClient.signUp.email({
			name,
			email,
			password,
			callbackURL: "/dashboard",
		});

		if (signUpError) {
			setIsLoading(false);
			setError(signUpError.message ?? "Failed to sign up");
			return;
		}

		if (data) {
			// Full page redirect so the next request sends the session cookie; avoids loop.
			window.location.replace("/dashboard");
			return;
		}

		// Neither data nor signUpError: shouldn't happen, but don't strand the
		// button in a permanent spinner if it does.
		setIsLoading(false);
	}

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Create account</h1>
					<p className="text-base-content/70">Sign up for Receipts Scanner</p>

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
								htmlFor="name"
							>
								Name
							</label>
							<input
								id="name"
								type="text"
								placeholder="Your name"
								className="input input-bordered w-full"
								value={name}
								onChange={(e) => setName(e.target.value)}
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
								placeholder="Min. 8 characters"
								className="input input-bordered w-full"
								value={password}
								onChange={(e) => setPassword(e.target.value)}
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
									"Create account"
								)}
							</button>
							<Link to="/login" className="btn btn-ghost w-full text-center">
								Already have an account? Log in
							</Link>
						</div>
					</form>
				</div>
			</div>
		</div>
	);
}
