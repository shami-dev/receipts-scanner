import { Link, Outlet } from "react-router";
import { authClient } from "~/lib/auth-client";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/layout";

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	return { user };
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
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
						id="sign-out"
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={handleSignOut}
					>
						Sign out
					</button>
				</div>
			</nav>

			<Outlet />
		</div>
	);
}
