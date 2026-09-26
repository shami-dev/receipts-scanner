import { useId, useRef } from "react";
import {
	NavLink,
	Outlet,
	type ShouldRevalidateFunctionArgs,
} from "react-router";
import {
	ChartBarIcon,
	ChartLineIcon,
	CloudArrowUpIcon,
	ListIcon,
	ReceiptIcon,
	TrayIcon,
} from "~/components/icons";
import { type NavLinkEntry, NavLinks } from "~/components/nav-links";
import { UserMenu } from "~/components/user-menu";
import { requireUserMiddleware } from "~/lib/auth-middleware.server";
import { userContext } from "~/lib/context";
import { countFailedInboundEmails } from "~/lib/inbound-email.server";
import { servedFromLoaderCache } from "~/lib/loader-cache";
import { countPendingReceipts } from "~/lib/pending-receipt.server";
import { peekDailyQuota } from "~/lib/rate-limit.server";

import type { Route } from "./+types/layout";

export const middleware: Route.MiddlewareFunction[] = [requireUserMiddleware];

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	// Independent reads, run concurrently.
	const [quota, pendingCount, failedEmailCount] = await Promise.all([
		// The scan allowance is computed on every upload but was never shown; an
		// exhausted limit surfaced only as a generic error on `/upload`. The
		// chip makes it visible from anywhere in the app.
		peekDailyQuota(user.id, "receipt_upload", { request }),
		// The To review list nav count — a `count(*)`, not a fetch of `/to-review`'s
		// full rows (each carries the extraction's `extracted` JSON).
		countPendingReceipts(user.id),
		// A failed email is also something waiting on the user, so it counts
		// toward the same badge rather than being invisible until `/to-review`.
		countFailedInboundEmails(user.id, { request }),
	]);
	return {
		user,
		quota: { remaining: quota.remaining, limit: quota.limit },
		pendingCount: pendingCount + failedEmailCount,
	};
}

// Search-param-only navs on these two pathnames never change what this loader
// reads (quota, pending count, failed-email count) — dashboard's range picker,
// /receipts' debounced search and Load more all just change the URL. Scoped to
// these two rather than "same pathname, different search" in general: a
// review's "Save and next" 302-redirects to `/to-review/receipt?token=B`,
// which arrives with no `formMethod` and would otherwise look identical to a
// harmless search-only nav, leaving the nav badge stale after a save/discard.
const SEARCH_ONLY_PATHNAMES = new Set(["/dashboard", "/receipts"]);

export function shouldRevalidate({
	currentUrl,
	nextUrl,
	formMethod,
	defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
	// Going back to a page the client loader cache still holds: the page shows
	// with no server request at all, as long as this loader doesn't make one.
	// The nav badge and quota chip keep the values from the last load — every
	// action in this tab still reloads them; a receipt that arrives by email
	// shows on the next navigation the cache doesn't answer.
	if (servedFromLoaderCache({ currentUrl, nextUrl, formMethod })) {
		return false;
	}
	if (
		currentUrl.pathname === nextUrl.pathname &&
		SEARCH_ONLY_PATHNAMES.has(nextUrl.pathname) &&
		currentUrl.search !== nextUrl.search
	) {
		return false;
	}
	return defaultShouldRevalidate;
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
	const { user, quota, pendingCount } = loaderData;
	const menuPanelRef = useRef<HTMLDivElement>(null);
	const menuPanelId = useId();

	// Ordered by the job each does: understand (Dashboard, then Prices — the
	// same question per product), inspect (Receipts), resolve exceptions (To
	// review), then add new data (Upload) —
	// the one primary action, so it alone is a button. Outlined, not filled:
	// a filled one here competed with every page's own primary action.
	const navLinks: NavLinkEntry[] = [
		{ to: "/dashboard", label: "Dashboard", icon: ChartBarIcon },
		{ to: "/prices", label: "Prices", icon: ChartLineIcon },
		{ to: "/receipts", label: "Receipts", icon: ReceiptIcon },
		{
			to: "/to-review",
			label: "To review",
			icon: TrayIcon,
			count: pendingCount,
		},
		{ to: "/upload", label: "Upload", icon: CloudArrowUpIcon, primary: true },
	];

	return (
		<div className="min-h-screen">
			{/* One fixed-height row at every width; it scrolls away with the page
			 * (only the dashboard header below it is sticky). Below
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
			<nav className="h-14 border-hairline border-b bg-base-100 px-4">
				<div className="mx-auto grid h-full max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-x-4">
					<div className="col-start-1 flex items-center gap-4 justify-self-start sm:gap-8">
						<NavLink
							to="/dashboard"
							prefetch="intent"
							className="focus-ring hidden whitespace-nowrap font-semibold tracking-tight sm:block"
						>
							Receipts Scanner
						</NavLink>

						<button
							type="button"
							popoverTarget={menuPanelId}
							className="btn btn-square btn-ghost focus-ring h-11 min-h-11 w-11 sm:hidden [anchor-name:--nav-menu]"
							aria-label="Open navigation menu"
						>
							<ListIcon aria-hidden className="h-4 w-4" />
						</button>
						<div
							ref={menuPanelRef}
							id={menuPanelId}
							popover="auto"
							className="dropdown dropdown-start mt-2 min-w-48 rounded-box border border-hairline bg-base-100 p-2 shadow-lg [position-anchor:--nav-menu] sm:hidden"
						>
							<ul>
								<NavLinks
									links={navLinks}
									asListItems
									// No full page load on this navigation to auto-dismiss the
									// popover, so close it explicitly (same reasoning as
									// `ThemeOptions`'s `onSelect`).
									onNavigate={() => menuPanelRef.current?.hidePopover()}
									className="focus-ring-inset flex items-center gap-2 whitespace-nowrap rounded-field px-3 py-2 text-sm tabular-nums"
									activeClassName="bg-wash font-medium"
									inactiveClassName="hover:bg-wash"
									iconClassName="h-4 w-4"
								/>
							</ul>
						</div>
					</div>

					{/* Centred in the bar independently of the wordmark and user menu
					 * widths (a grid column, not just flexed leftover space).
					 * Explicit `col-start-2` because a `display:none` grid item is
					 * skipped by auto-placement below `sm` — without it the user menu
					 * would slide into this column instead of its own. Centre-aligned
					 * (not baseline) so each link's icon lines up with its label
					 * instead of sitting off the text baseline. Both link states
					 * carry the 2px underline + padding, so activating one never
					 * nudges the row — only the colour. `tabular-nums` keeps To review's
					 * digits from nudging its width as the count changes. */}
					<div className="col-start-2 hidden h-full items-stretch text-sm sm:flex">
						<NavLinks
							links={navLinks}
							className="focus-ring -mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 tabular-nums"
							activeClassName="border-primary font-medium"
							inactiveClassName="relative border-transparent after:absolute after:inset-x-0 after:-bottom-[2px] after:h-[2px] after:origin-left after:scale-x-0 after:bg-base-content/30 after:transition-transform after:duration-250 hover:after:scale-x-100 data-[active-side=left]:after:origin-right motion-reduce:after:transition-none"
							iconClassName="h-4 w-4"
							primaryClassName="btn btn-outline btn-sm focus-ring ml-3 self-center whitespace-nowrap font-normal"
						/>
					</div>

					<div className="col-start-3 flex flex-none items-center justify-self-end">
						<UserMenu name={user?.name} email={user?.email} quota={quota} />
					</div>
				</div>
			</nav>

			{/* Horizontal inset only narrows below `sm` — a phone has less room to
			 * give up than a tablet or desktop does. */}
			<div className="px-3 py-4 sm:p-4">
				<Outlet />
			</div>
		</div>
	);
}
