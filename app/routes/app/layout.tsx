import { useEffect, useId, useRef } from "react";
import {
	Link,
	NavLink,
	Outlet,
	type ShouldRevalidateFunctionArgs,
	useLocation,
} from "react-router";
import { DemoBar } from "~/components/demo/demo-bar";
import { EmailArrivalNotice } from "~/components/email-arrival-notice";
import {
	ChartBarIcon,
	ChartLineIcon,
	CloudArrowUpIcon,
	ListIcon,
	ReceiptIcon,
	TrayIcon,
} from "~/components/icons";
import { type NavLinkEntry, NavLinks } from "~/components/nav-links";
import { PageLoadingBar } from "~/components/page-loading-bar";
import { UserMenu } from "~/components/user-menu";
import { useRefreshOnReturn } from "~/hooks/use-refresh-on-return";
import { isTaskScreen, pagePathname } from "~/lib/app-shell";
import { requireUserMiddleware } from "~/lib/auth-middleware.server";
import { userContext } from "~/lib/context";
import { parseEmailSeen } from "~/lib/cookies.server";
import { isDemoUser } from "~/lib/demo.server";
import { emailArrivalsFrom, postEmailSeen } from "~/lib/email-arrivals";
import { listFailedInboundEmails } from "~/lib/inbound-email.server";
import { servedFromLoaderCache } from "~/lib/loader-cache";
import {
	countPendingReceipts,
	summarizeEmailedReceiptsSince,
} from "~/lib/pending-receipt.server";
import { peekDailyQuota } from "~/lib/rate-limit.server";

import type { Route } from "./+types/layout";

export const middleware: Route.MiddlewareFunction[] = [requireUserMiddleware];

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const demo = isDemoUser(user);
	// /to-review shows everything that arrived by email, so a visit there is
	// the user being told: no arrival notice on it, and the clock moves to now.
	// Not by a `Set-Cookie` here: hovering a To review link prefetches
	// `/to-review.data` with every route's loader, this one included, and that
	// would mark everything seen unseen. The time goes back as
	// `markEmailSeenAt`, and the component posts it once the page has actually
	// rendered. Times are whole seconds, so a receipt landing in the same second as the
	// visit (after the page read its list) goes unannounced; the To review
	// count still has it. A failed email counts by when it was received, so
	// one still scanning during a visit and failing after it isn't announced
	// either — the visit showed it as scanning.
	const onToReview = pagePathname(request.url) === "/to-review";
	const emailSeen = onToReview ? null : await parseEmailSeen(request);
	// Independent reads, run concurrently.
	const [quota, pendingCount, failedEmails, emailedReady] = await Promise.all([
		// The scan allowance is computed on every upload but was never shown; an
		// exhausted limit surfaced only as a generic error on `/upload`. The
		// chip makes it visible from anywhere in the app.
		peekDailyQuota(user.id, "receipt_upload", { request }),
		// The To review list nav count — a `count(*)`, not a fetch of `/to-review`'s
		// full rows (each carries the extraction's `extracted` JSON).
		countPendingReceipts(user.id),
		// A failed email is also something waiting on the user, so it counts
		// toward the same badge rather than being invisible until `/to-review`.
		listFailedInboundEmails(user.id, { request }),
		// Not in the demo either: closing the notice moves this browser's own
		// clock (see `markEmailSeenAt` below).
		onToReview || demo
			? null
			: summarizeEmailedReceiptsSince(user.id, emailSeen),
	]);
	const loaded = {
		user,
		// Read through `useIsDemo`.
		demo,
		// Not in the demo: the cookie is this browser's, and moving it would
		// hide arrivals from the visitor's own account.
		markEmailSeenAt: onToReview && !demo ? Math.floor(Date.now() / 1000) : null,
		quota: { remaining: quota.remaining, limit: quota.limit },
		pendingCount: pendingCount + failedEmails.length,
		// What came in by email since the user was last told — the arrival
		// notice. Failed emails count by when they were received.
		emailArrivals: emailedReady
			? emailArrivalsFrom(
					emailedReady,
					failedEmails
						.map(({ receivedAt }) => receivedAt)
						.filter((at) => emailSeen === null || at > emailSeen),
				)
			: null,
	};
	return loaded;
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
	// shows on the next navigation the cache doesn't answer, or when the tab
	// comes back into view (`useRefreshOnReturn`).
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
	const { user, demo, quota, pendingCount, emailArrivals, markEmailSeenAt } =
		loaderData;
	const menuPanelRef = useRef<HTMLDivElement>(null);
	const menuPanelId = useId();
	const { pathname, search } = useLocation();
	const taskScreen = isTaskScreen(pathname, search);
	useRefreshOnReturn(!taskScreen);
	// See `markEmailSeenAt` in the loader. A failed post only means the notice
	// shows these arrivals once more.
	useEffect(() => {
		if (markEmailSeenAt !== null) void postEmailSeen(markEmailSeenAt);
	}, [markEmailSeenAt]);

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
			{demo && <DemoBar />}

			{/* One fixed-height row at every width; it scrolls away with the page
			 * (only the dashboard header below it is sticky). Below
			 * `md` the links collapse into a hamburger menu (same daisyUI
			 * Popover-API pattern as `UserMenu`) instead of the inline tab row —
			 * five full-width labels plus the wordmark and user menu don't fit
			 * one line there, and shaving space off individual labels (as
			 * a previous version of this nav did) just breaks again with the
			 * next link. From `md` to `lg` the row fits only without the link
			 * icons. The user menu is the one part that gives way: it takes the
			 * space the rest leaves and truncates the name to it, so a long
			 * name or a big To review count never widens the page.
			 *
			 * The bar and its border span the viewport; its content sits in the
			 * dashboard's centred `max-w-7xl` column, so on a wide screen the
			 * wordmark and the user menu line up with "Spending" and the panel
			 * edges. Pages with a narrower column of their own (review is
			 * `max-w-6xl`) sit just inside the nav's edges. */}
			<nav className="h-14 border-hairline border-b bg-base-100 px-4">
				<div className="mx-auto grid h-full max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-x-4">
					<div className="col-start-1 flex items-center gap-4 justify-self-start">
						<button
							type="button"
							popoverTarget={menuPanelId}
							className="btn btn-square btn-ghost focus-ring h-11 min-h-11 w-11 md:hidden [anchor-name:--nav-menu]"
							aria-label="Open navigation menu"
						>
							<ListIcon aria-hidden className="h-4 w-4" />
						</button>
						<div
							ref={menuPanelRef}
							id={menuPanelId}
							popover="auto"
							className="dropdown dropdown-start mt-2 min-w-48 rounded-box border border-hairline bg-base-100 p-2 shadow-lg [position-anchor:--nav-menu] md:hidden"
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

						<NavLink
							to="/dashboard"
							prefetch="intent"
							className="focus-ring hidden whitespace-nowrap font-semibold tracking-tight sm:block"
						>
							Receipts Scanner
						</NavLink>
					</div>

					{/* Centred in the bar independently of the wordmark and user menu
					 * widths (a grid column, not just flexed leftover space).
					 * Explicit `col-start-2` because a `display:none` grid item is
					 * skipped by auto-placement below `md` — without it the user menu
					 * would slide into this column instead of its own. Centre-aligned
					 * (not baseline) so each link's icon lines up with its label
					 * instead of sitting off the text baseline. Both link states
					 * carry the 2px underline + padding, so activating one never
					 * nudges the row — only the colour. The tab whose page is loading
					 * gets the active underline at 40% straight away, so the click
					 * shows before the bar does. `tabular-nums` keeps To review's
					 * digits from nudging its width as the count changes. */}
					<div className="col-start-2 hidden h-full items-stretch text-sm md:flex">
						<NavLinks
							links={navLinks}
							className="focus-ring -mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 tabular-nums"
							activeClassName="border-primary font-medium"
							pendingClassName="border-primary/40"
							inactiveClassName="relative border-transparent after:absolute after:inset-x-0 after:-bottom-[2px] after:h-[2px] after:origin-left after:scale-x-0 after:bg-base-content/30 after:transition-transform after:duration-250 hover:after:scale-x-100 data-[active-side=left]:after:origin-right motion-reduce:after:transition-none"
							iconClassName="hidden h-4 w-4 lg:block"
							primaryClassName="btn btn-outline btn-sm focus-ring ml-3 self-center whitespace-nowrap font-normal"
						/>
					</div>

					<div className="col-start-3 flex min-w-0 max-w-full items-center justify-self-end">
						<UserMenu
							name={user?.name}
							email={user?.email}
							quota={quota}
							demo={demo}
						/>
					</div>
				</div>
			</nav>

			{/* The one loading state for a move to another page. A reload of the
			 * same page keeps that page's own in-place state instead (the
			 * dashboard dims its panels for a new period), and a form keeps its
			 * button busy: the rule is `pageChangeTarget` in `app-shell.ts`, and
			 * a new page should follow it rather than add a spinner of its own. */}
			<PageLoadingBar />

			{/* Horizontal inset only narrows below `sm` — a phone has less room to
			 * give up than a tablet or desktop does. Where the Upload button
			 * floats, the bottom inset grows by its 48px plus its 16px offset, so
			 * the last row of a list can scroll out from under it. */}
			<div
				className={`px-3 pt-4 sm:px-4 ${taskScreen ? "pb-4" : "pb-20 md:pb-4"}`}
			>
				<Outlet />
			</div>

			{/* Below `md` Upload is otherwise only inside the ☰ menu, so after a
			 * save lands on the dashboard there's no visible way to add the next
			 * receipt. daisyUI's `fab` places it bottom-right; a single child
			 * with no `tabindex` is a plain button, not a speed dial. Not on
			 * task screens: the editors' sticky save bar sits in that corner,
			 * and on `/upload` it would link to the page itself. The flash toast
			 * lifts clear of it (`app.css`, `[data-upload-fab]`) by this
			 * button's `btn-lg` 48px plus a gap — resize one, resize both. */}
			{taskScreen ? null : (
				<div
					data-upload-fab
					className="fab bottom-[max(1rem,env(safe-area-inset-bottom))] md:hidden"
				>
					<Link
						to="/upload"
						prefetch="intent"
						aria-label="Upload receipts"
						className="btn btn-circle btn-lg btn-primary focus-ring shadow-lg"
					>
						<CloudArrowUpIcon aria-hidden className="h-6 w-6" />
					</Link>
				</div>
			)}

			{/* The loader already sends no arrivals on /to-review; checked here
			 * too, so a cached copy of that page could never show the notice
			 * over the list it describes. */}
			{emailArrivals && !taskScreen && pathname !== "/to-review" ? (
				<EmailArrivalNotice arrivals={emailArrivals} />
			) : null}
		</div>
	);
}
