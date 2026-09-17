import { NavLink, Outlet } from "react-router";
import { ThemeMenu } from "~/components/theme-menu";
import { QuotaChip } from "~/components/upload/quota";
import { UserMenu } from "~/components/user-menu";
import { countFailedInboundEmails } from "~/lib/inbound-email.server";
import { countPendingReceipts } from "~/lib/pending-receipt.server";
import { peekDailyQuota } from "~/lib/rate-limit.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/layout";

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	// Independent reads, run concurrently.
	const [quota, pendingCount, failedEmailCount] = await Promise.all([
		// The scan allowance is computed on every upload but was never shown; an
		// exhausted limit surfaced only as a generic error on `/upload`. The
		// chip makes it visible from anywhere in the app.
		peekDailyQuota(user.id, "receipt_upload", { request }),
		// The Inbox nav count — shared with `/inbox`'s own loader on the same
		// request via `listPendingReceipts`'s per-navigation cache.
		countPendingReceipts(user.id, { request }),
		// A failed email is also something waiting on the user, so it counts
		// toward the same badge rather than being invisible until `/inbox`.
		countFailedInboundEmails(user.id, { request }),
	]);
	return {
		user,
		quota: { remaining: quota.remaining, limit: quota.limit },
		pendingCount: pendingCount + failedEmailCount,
	};
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
	const { user, quota, pendingCount } = loaderData;

	return (
		<div className="min-h-screen">
			{/* One fixed-height row at every width, so the sticky dashboard header
			 * can pin at a constant `--app-nav-h` below it (no measuring). Below
			 * `sm` the wordmark is dropped — it points at `/dashboard`, the same
			 * as the Dashboard link right beside it — so the links and the user
			 * menu fit one line on a ~343px phone. The quota chip and theme
			 * toggle are `md`+-only there; below that they're reachable inside
			 * the user menu instead (see `UserMenu`). `ml-auto` keeps the
			 * identity group right-aligned.
			 *
			 * The bar and its border span the viewport; its content sits in the
			 * dashboard's centred `max-w-7xl` column, so on a wide screen the
			 * wordmark and the user menu line up with "Spending" and the panel
			 * edges. Pages with a narrower column of their own (review is
			 * `max-w-6xl`) sit just inside the nav's edges. */}
			<nav className="sticky top-0 z-40 h-14 border-hairline border-b bg-base-100 px-4">
				<div className="mx-auto flex h-full max-w-7xl items-center gap-x-4">
					<div className="flex items-baseline gap-4 sm:gap-8">
						<NavLink
							to="/dashboard"
							className="focus-ring hidden whitespace-nowrap font-semibold tracking-tight sm:block"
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
									`focus-ring border-b-2 pb-0.5 ${
										isActive
											? "border-primary font-medium"
											: "border-transparent text-base-content/70"
									}`
								}
							>
								Upload
							</NavLink>
							<NavLink
								to="/inbox"
								className={({ isActive }) =>
									`focus-ring whitespace-nowrap border-b-2 pb-0.5 ${
										isActive
											? "border-primary font-medium"
											: "border-transparent text-base-content/70"
									}`
								}
							>
								{/* Below `sm` the parenthesised form doesn't fit a ~343px phone
								 * alongside Upload/Dashboard/Receipts, so it drops the parens
								 * there instead of wrapping (`whitespace-nowrap` keeps "Inbox"
								 * and its count on one line, like every other link here).
								 * `tabular-nums` keeps the digits from nudging the link's width
								 * as the count changes. */}
								Inbox
								{pendingCount > 0 && (
									<>
										<span className="hidden tabular-nums sm:inline">
											{" "}
											({pendingCount})
										</span>
										<span className="tabular-nums sm:hidden">
											{" "}
											{pendingCount}
										</span>
									</>
								)}
							</NavLink>
							<NavLink
								to="/dashboard"
								className={({ isActive }) =>
									`focus-ring border-b-2 pb-0.5 ${
										isActive
											? "border-primary font-medium"
											: "border-transparent text-base-content/70"
									}`
								}
							>
								Dashboard
							</NavLink>
							<NavLink
								to="/receipts"
								className={({ isActive }) =>
									`focus-ring border-b-2 pb-0.5 ${
										isActive
											? "border-primary font-medium"
											: "border-transparent text-base-content/70"
									}`
								}
							>
								Receipts
							</NavLink>
						</div>
					</div>
					<div className="ml-auto flex flex-none items-center gap-3 md:gap-4">
						<div className="hidden items-center gap-3 md:flex md:gap-4">
							<QuotaChip remaining={quota.remaining} limit={quota.limit} />
							<ThemeMenu />
							<span className="h-4 w-px bg-hairline" aria-hidden="true" />
						</div>
						<UserMenu name={user?.name} email={user?.email} quota={quota} />
					</div>
				</div>
			</nav>

			<div className="p-4">
				<Outlet />
			</div>
		</div>
	);
}
