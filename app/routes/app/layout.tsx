import { useId, useRef } from "react";
import { NavLink, Outlet } from "react-router";
import {
	ChartBarIcon,
	CloudArrowUpIcon,
	ListIcon,
	ReceiptIcon,
	TrayIcon,
} from "~/components/icons";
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
	const menuPanelRef = useRef<HTMLDivElement>(null);
	const menuPanelId = useId();

	const navLinks = [
		{ to: "/upload", label: "Upload", icon: CloudArrowUpIcon },
		{
			to: "/inbox",
			label: pendingCount > 0 ? `Inbox (${pendingCount})` : "Inbox",
			icon: TrayIcon,
		},
		{ to: "/dashboard", label: "Dashboard", icon: ChartBarIcon },
		{ to: "/receipts", label: "Receipts", icon: ReceiptIcon },
	];

	return (
		<div className="min-h-screen">
			{/* One fixed-height row at every width, so the sticky dashboard header
			 * can pin at a constant `--app-nav-h` below it (no measuring). Below
			 * `sm` the links collapse into a hamburger menu (same daisyUI
			 * Popover-API pattern as `UserMenu`) instead of the inline tab row —
			 * four full-width labels plus the wordmark and user menu don't fit
			 * one line on a phone, and shaving space off individual labels (as
			 * a previous version of this nav did) just breaks again with the
			 * next link. The quota chip and theme toggle are `md`+-only in the
			 * bar; below that they're reachable inside the user menu instead
			 * (see `UserMenu`). `ml-auto` keeps the identity group
			 * right-aligned.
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

						<button
							type="button"
							popoverTarget={menuPanelId}
							className="btn btn-ghost btn-sm sm:hidden [anchor-name:--nav-menu]"
							aria-label="Open navigation menu"
						>
							<ListIcon aria-hidden className="h-5 w-5" />
						</button>
						<div
							ref={menuPanelRef}
							id={menuPanelId}
							popover="auto"
							className="dropdown dropdown-start mt-2 min-w-48 rounded-box border border-hairline bg-base-100 p-2 shadow-lg [position-anchor:--nav-menu] sm:hidden"
						>
							<ul>
								{navLinks.map(({ to, label, icon: Icon }) => (
									<li key={to}>
										<NavLink
											to={to}
											// No full page load on this navigation to auto-dismiss the
											// popover, so close it explicitly (same reasoning as
											// `ThemeOptions`'s `onSelect`).
											onClick={() => menuPanelRef.current?.hidePopover()}
											className={({ isActive }) =>
												`focus-ring-inset flex items-center gap-2 whitespace-nowrap rounded-field px-3 py-2 text-base tabular-nums ${
													isActive
														? "bg-wash font-medium"
														: "text-base-content/70 hover:bg-wash"
												}`
											}
										>
											<Icon aria-hidden className="h-4 w-4" />
											{label}
										</NavLink>
									</li>
								))}
							</ul>
						</div>

						<div className="hidden items-baseline gap-6 text-sm sm:flex">
							{/* The wordmark and the links share a baseline, so the links
							 * sit on the same line as it despite the smaller type. Both
							 * link states carry the 2px underline + padding, so
							 * activating one never nudges its baseline — only the colour.
							 * `tabular-nums` keeps Inbox's digits from nudging its width
							 * as the count changes. */}
							{navLinks.map((link) => (
								<NavLink
									key={link.to}
									to={link.to}
									className={({ isActive }) =>
										`focus-ring whitespace-nowrap border-b-2 pb-0.5 tabular-nums ${
											isActive
												? "border-primary font-medium"
												: "border-transparent text-base-content/70"
										}`
									}
								>
									{link.label}
								</NavLink>
							))}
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
