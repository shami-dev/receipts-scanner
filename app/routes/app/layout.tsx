import { useEffect } from "react";
import {
	Outlet,
	type ShouldRevalidateFunctionArgs,
	useLocation,
} from "react-router";
import { DemoBar } from "~/components/demo/demo-bar";
import { EmailArrivalNotice } from "~/components/email-arrival-notice";
import { PageLoadingBar } from "~/components/page-loading-bar";
import { AppFrame } from "~/components/shell/app-frame";
import { useRefreshOnReturn } from "~/hooks/use-refresh-on-return";
import {
	isTaskScreen,
	movesOffline,
	onlyHashChanges,
	pagePathname,
} from "~/lib/app-shell";
import { requireUserMiddleware } from "~/lib/auth-middleware.server";
import { userContext } from "~/lib/context";
import { parseEmailSeen } from "~/lib/cookies.server";
import { isDemoUser } from "~/lib/demo.server";
import { emailArrivalsFrom, postEmailSeen } from "~/lib/email-arrivals";
import { readInboundEmailEnv } from "~/lib/env.server";
import { listFailedInboundEmails } from "~/lib/inbound-email.server";
import { servedFromLoaderCache } from "~/lib/loader-cache";
import {
	countPendingReceipts,
	summarizeEmailedReceiptsSince,
} from "~/lib/pending-receipt.server";
import { isFinding, onlyFindChanges } from "~/lib/prices/find-link";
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
		// The scan allowance, for the account menu.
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
		// Whether the Add menu offers "Forward by email".
		emailIntake: !demo && readInboundEmailEnv() !== null,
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
// reads (quota, pending count, failed-email count) — the dashboard's period,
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
	if (onlyHashChanges({ currentUrl, nextUrl, formMethod })) return false;
	if (onlyFindChanges({ currentUrl, nextUrl, formMethod })) return false;
	if (movesOffline({ online: navigator.onLine, formMethod })) return false;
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
	const {
		user,
		demo,
		quota,
		pendingCount,
		emailIntake,
		emailArrivals,
		markEmailSeenAt,
	} = loaderData;
	const { pathname, search } = useLocation();
	// A price being looked up is a task too, in a store with little signal as
	// often as not: a refresh that fails would take the answer away.
	const taskScreen =
		isTaskScreen(pathname, search) || isFinding(pathname, search);
	useRefreshOnReturn(!taskScreen);
	// See `markEmailSeenAt` in the loader. A failed post only means the notice
	// shows these arrivals once more.
	useEffect(() => {
		if (markEmailSeenAt !== null) void postEmailSeen(markEmailSeenAt);
	}, [markEmailSeenAt]);

	return (
		<AppFrame
			userId={user.id}
			account={{ name: user.name, email: user.email, quota, demo }}
			waiting={pendingCount}
			emailIntake={emailIntake}
			banner={demo ? <DemoBar /> : null}
		>
			{/* The one loading state for a move to another page. A reload of the
			 * same page keeps that page's own in-place state instead (the
			 * dashboard dims its panels for a new period), and a form keeps its
			 * button busy: the rule is `pageChangeTarget` in `app-shell.ts`, and
			 * a new page should follow it rather than add a spinner of its own. */}
			<PageLoadingBar />

			<Outlet />

			{/* The loader already sends no arrivals on /to-review; checked here
			 * too, so a cached copy of that page could never show the notice
			 * over the list it describes. */}
			{emailArrivals && !taskScreen && pathname !== "/to-review" ? (
				<EmailArrivalNotice arrivals={emailArrivals} />
			) : null}
		</AppFrame>
	);
}
