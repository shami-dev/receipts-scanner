import { NavLink, Outlet } from "react-router";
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
		<div className="min-h-screen">
			{/* Wraps rather than overflows: the four items need ~460px and a phone
			 * gives the nav 343px, so below `sm` the identity group drops to a
			 * second line instead of pushing every page sideways. `ml-auto` rather
			 * than `justify-between` so that group stays right-aligned once it is
			 * alone on its own row. */}
			<nav className="flex flex-wrap items-center gap-x-4 gap-y-2 border-base-300 border-b bg-base-100 px-4 py-3">
				<div className="flex items-baseline gap-4 sm:gap-8">
					<NavLink
						to="/dashboard"
						className="whitespace-nowrap font-semibold tracking-tight"
					>
						Receipts Scanner
					</NavLink>
					<div className="flex items-baseline gap-6 text-sm">
						<NavLink
							to="/upload"
							className={({ isActive }) =>
								// The wordmark and the links share a baseline, so the links
								// sit on the same line as it despite the smaller type. Both
								// link states carry the 2px underline + padding, so
								// activating one never nudges its baseline — only the colour.
								`border-b-2 pb-0.5 ${
									isActive
										? "border-primary font-medium"
										: "border-transparent text-base-content/70"
								}`
							}
						>
							Upload
						</NavLink>
						<NavLink
							to="/dashboard"
							className={({ isActive }) =>
								`border-b-2 pb-0.5 ${
									isActive
										? "border-primary font-medium"
										: "border-transparent text-base-content/70"
								}`
							}
						>
							Dashboard
						</NavLink>
					</div>
				</div>
				<div className="flex flex-none items-center ml-auto gap-3 md:gap-4">
					<QuotaChip remaining={quota.remaining} limit={quota.limit} />
					<span
						className="hidden h-4 w-px bg-base-300 md:block"
						aria-hidden="true"
					/>
					<div className="flex items-center gap-2.5">
						<span className="sr-only text-sm text-base-content/70 md:not-sr-only">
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
				</div>
			</nav>

			<div className="p-4">
				<Outlet />
			</div>
		</div>
	);
}
