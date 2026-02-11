import { Link, redirect } from "react-router";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import { getTotalsForUser } from "~/lib/receipts.server";

import type { Route } from "./+types/dashboard";

export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}
	const { totalSpentCents, receiptCount } = await getTotalsForUser(
		session.user.id,
	);
	return {
		user: session.user,
		totalSpentCents,
		receiptCount,
	};
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
	const { user } = loaderData;

	async function handleSignOut() {
		await authClient.signOut({
			fetchOptions: {
				onSuccess: () => {
					window.location.href = "/";
				},
			},
		});
	}

	return (
		<div className="min-h-screen p-4">
			<nav className="navbar bg-base-200 rounded-lg mb-6">
				<div className="flex-1">
					<Link to="/" className="btn btn-ghost text-xl">
						Receipts Scanner
					</Link>
				</div>
				<div className="flex-none gap-2">
					<span className="text-sm text-base-content/70">
						{user?.name ?? user?.email}
					</span>
					<button
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={handleSignOut}
					>
						Sign out
					</button>
				</div>
			</nav>

			<main className="container mx-auto">
				<h1 className="text-2xl font-bold mb-4">Dashboard</h1>
				<p className="text-base-content/70 mb-6">
					Welcome back, {user?.name ?? user?.email}! You are signed in.
				</p>

				<div className="stats shadow bg-base-200 mb-6">
					<div className="stat">
						<div className="stat-title">Total spent</div>
						<div className="stat-value text-primary">
							{new Intl.NumberFormat("de-DE", {
								style: "currency",
								currency: "EUR",
							}).format(loaderData.totalSpentCents / 100)}
						</div>
						<div className="stat-desc">
							{loaderData.receiptCount} receipt
							{loaderData.receiptCount === 1 ? "" : "s"} processed
						</div>
					</div>
				</div>

				<Link to="/upload" className="btn btn-primary">
					Upload receipts
				</Link>
			</main>
		</div>
	);
}
