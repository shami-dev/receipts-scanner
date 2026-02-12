import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { authClient } from "~/lib/auth-client";

export default function Register() {
	const navigate = useNavigate();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(false);

	const { data: session, isPending, refetch } = authClient.useSession();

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

		const { data, error: signUpError } = await authClient.signUp.email({
			name,
			email,
			password,
			callbackURL: "/dashboard",
		});

		setIsLoading(false);

		if (signUpError) {
			setError(signUpError.message ?? "Failed to sign up");
			return;
		}

		if (data) {
			await refetch();
			navigate("/dashboard", { replace: true });
		}
	}

	return (
		<div className="flex min-h-screen items-center justify-center p-4">
			<div className="card w-full max-w-md bg-base-100 shadow-xl">
				<div className="card-body">
					<h1 className="card-title text-2xl">Create account</h1>
					<p className="text-base-content/70">Sign up for Receipts Scanner</p>

					<form onSubmit={handleSubmit} className="space-y-4">
						{error && (
							<div className="alert alert-error">
								<span>{error}</span>
							</div>
						)}

						<div className="form-control">
							<label className="label" htmlFor="name">
								<span className="label-text">Name</span>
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
