import { data, useLocation, useNavigation } from "react-router";
import { CardColumns } from "~/components/dashboard/card-columns";
import {
	DashboardPage,
	DashboardStage,
	Pager,
} from "~/components/dashboard/dashboard-stage";
import {
	DashboardFailed,
	FirstReceipt,
	NoReceiptsInPeriod,
} from "~/components/dashboard/dashboard-states";
import { InsightSheet } from "~/components/dashboard/insight-sheet";
import { PeriodSheet } from "~/components/dashboard/period-sheet";
import { useOpenSheet } from "~/components/dashboard/sheet-link";
import { SpendingSlip } from "~/components/dashboard/spending-slip";
import { FlashToast } from "~/components/ui/flash-toast";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { readFlash } from "~/lib/flash.server";
import { buildPeriodView } from "~/lib/insights";
import {
	dayOf,
	latestMonth,
	monthKeyOf,
	nearestPeriod,
	periodName,
	readPeriod,
} from "~/lib/insights/period";
import { withLoaderCache } from "~/lib/loader-cache";
import { getInsightReceiptsForUser } from "~/lib/receipts.server";

import type { Route } from "./+types/dashboard";

/**
 * The dashboard of one month (`?period=2026-12`) or year (`?period=2026`), and
 * of the latest month with receipts when the address names none.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const today = dayOf(new Date());
	const [{ toast, headers }, receipts] = await Promise.all([
		readFlash(request),
		getInsightReceiptsForUser(user.id),
	]);

	const months = [...new Set(receipts.map(({ day }) => monthKeyOf(day)))];
	const latest = latestMonth(months, today);
	if (latest === undefined) {
		return data({ kind: "empty" as const, toast }, { headers });
	}

	const asked = readPeriod(new URL(request.url).searchParams.get("period"));
	// The demo opens on its last whole month: its current one can be days old.
	const wholeMonths = months.filter((month) => month < monthKeyOf(today));
	const key =
		asked?.key ?? ((isDemoUser(user) && wholeMonths.at(-1)) || latest);
	const page = { key, months, today, toast };
	const view = buildPeriodView(receipts, key, today);
	return view
		? data({ kind: "period" as const, ...page, view }, { headers })
		: data(
				{
					kind: "closed" as const,
					...page,
					nearest: nearestPeriod(key, months),
				},
				{ headers },
			);
}

/**
 * Going back to the dashboard shows the copy loaded moments ago rather than
 * asking the server again; see `withLoaderCache`. The toast is dropped from
 * the stored copy so it only shows the first time.
 */
export async function clientLoader({
	request,
	serverLoader,
}: Route.ClientLoaderArgs) {
	return withLoaderCache(request, serverLoader, {
		forget: (page) => ({ ...page, toast: null }),
	});
}
// Also on hydration, so the page the visit started on is cached too.
// `serverLoader()` returns the server-rendered data there without a request.
clientLoader.hydrate = true as const;

/** Forward the loader's `Set-Cookie` on the document response too. */
export function headers({ loaderHeaders }: Route.HeadersArgs) {
	return loaderHeaders;
}

export function meta() {
	return [{ title: "Dashboard · Receipts Scanner" }];
}

type PageData = Exclude<Route.ComponentProps["loaderData"], { kind: "empty" }>;

export default function Dashboard({ loaderData }: Route.ComponentProps) {
	return (
		<>
			{loaderData.kind === "empty" ? (
				<FirstReceipt />
			) : (
				<Period page={loaderData} />
			)}
			{/* Fixed to the edge, so nothing moves to make room for it. */}
			<FlashToast toast={loaderData.toast} />
		</>
	);
}

function Period({ page }: { page: PageData }) {
	const { key, today } = page;
	const navigation = useNavigation();
	const { pathname, search } = useLocation();
	// Another period is a reload of this page: what is on it stays, dimmed,
	// until the new one is here. Opening a sheet loads nothing.
	const isReloading =
		navigation.state === "loading" &&
		navigation.location.pathname === pathname &&
		navigation.location.search !== search;
	const dimmed = `transition-opacity motion-reduce:transition-none ${isReloading ? "opacity-60" : ""}`;

	const view = page.kind === "period" ? page.view : null;
	const pager = view && (
		<Pager prev={view.prev} next={view.next} today={today} />
	);
	return (
		<DashboardPage>
			<DashboardStage period={key} today={today} pager={pager}>
				<div aria-busy={isReloading} className={dimmed}>
					{page.kind === "period" ? (
						<SpendingSlip slip={page.view.slip} isYear={page.view.isYear} />
					) : (
						<NoReceiptsInPeriod
							name={periodName(key, today)}
							nearest={page.nearest}
							nearestName={periodName(page.nearest, today)}
						/>
					)}
				</div>
			</DashboardStage>
			{view && (
				<section
					aria-label="Insights"
					aria-busy={isReloading}
					className={`dash-cards ${dimmed}`}
				>
					<CardColumns key={key} cards={view.cards} />
					<div className="pt-3 wide:hidden">{pager}</div>
				</section>
			)}
			<OpenSheet page={page} />
		</DashboardPage>
	);
}

function OpenSheet({ page }: { page: PageData }) {
	const { sheet: id, close, back } = useOpenSheet();
	if (id === null) return null;
	if (id === "period") {
		return (
			<PeriodSheet
				current={page.key}
				months={page.months}
				today={page.today}
				onClose={close}
			/>
		);
	}
	const sheet = page.kind === "period" ? page.view.sheets[id] : undefined;
	return (
		sheet && (
			<InsightSheet id={id} sheet={sheet} onClose={close} onBack={back} />
		)
	);
}

export function ErrorBoundary() {
	return <DashboardFailed />;
}
