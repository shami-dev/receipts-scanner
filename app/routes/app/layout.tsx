import { Link, Outlet } from "react-router";
import { QuotaChip } from "~/components/upload/quota";
import { authClient } from "~/lib/auth-client";
import { peekDailyQuota } from "~/lib/rate-limit.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/layout";

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	// The scan allowance is computed on every upload but was never shown; an
	// exhausted limit surfaced only as a generic error on `/upload`. The chip
	// makes it visible from anywhere in the app.
	const quota = await peekDailyQuota(user.id, "receipt_upload");
	return {
		user,
		quota: { remaining: quota.remaining, limit: quota.limit },
	};
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
	const { user, quota } = loaderData;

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
				<div className="flex flex-none items-center gap-3">
					<QuotaChip remaining={quota.remaining} limit={quota.limit} />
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
