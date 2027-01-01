import { type ReactNode, useEffect, useRef } from "react";
import { Link } from "react-router";
import { SheetLink } from "~/components/dashboard/sheet-link";
import {
	BackLine,
	CalendarLine,
	DownLine,
	GoLine,
} from "~/components/line-icons";
import { periodName } from "~/lib/insights/period";

/** The page inside the frame's own margins, which it takes back. */
export function DashboardPage({ children }: { children: ReactNode }) {
	return <main className="dash -mx-3 -my-4 sm:-mx-4">{children}</main>;
}

/**
 * The counter the receipt lies on: the page's heading, the period button and
 * what is on it. Beside the cards from 700px, where it stays in view.
 */
export function DashboardStage({
	period,
	today,
	pager,
	children,
}: {
	period: string;
	today: number;
	pager?: ReactNode;
	children: ReactNode;
}) {
	const ref = useRef<HTMLElement>(null);
	// How tall it is decides where it sticks: see `.dash-stage`.
	useEffect(() => {
		const stage = ref.current;
		if (!stage) return;
		const observer = new ResizeObserver(() =>
			stage.style.setProperty("--stage-height", `${stage.offsetHeight}px`),
		);
		observer.observe(stage);
		return () => observer.disconnect();
	}, []);
	return (
		<section ref={ref} className="dash-stage" aria-label="Summary">
			<div className="mx-auto mb-3 flex min-h-11 max-w-96 items-center justify-between gap-2 pl-1">
				<h1 className="font-semibold text-2xl text-ink tracking-tight">
					{periodName(period, today)}
				</h1>
				<PeriodButton />
			</div>
			<div className="mx-auto max-w-96">{children}</div>
			{pager && <div className="hidden pt-3 wide:block">{pager}</div>}
		</section>
	);
}

/**
 * Opens the list of periods (`PeriodSheet`). It says which one this is only
 * where the page's heading doesn't.
 */
export function PeriodButton({ children }: { children?: string }) {
	return (
		<SheetLink
			sheet="period"
			className="focus-ring flex h-11 shrink-0 items-center gap-2 rounded-key border border-rule/55 bg-card px-3 font-medium text-ink hover:border-rule"
		>
			<CalendarLine className="size-5" />
			{children}
			<span className="sr-only">
				{children ? ", pick another period" : "Pick another period"}
			</span>
			<DownLine className="size-4" />
		</SheetLink>
	);
}

/** The address of a period, on the page these parts are on. */
export type PeriodHref = (period: string) => string;
export const ownPeriodHref: PeriodHref = (period) => `?period=${period}`;

const TURN =
	"press-ink flex h-12 items-center gap-2 rounded-key px-2 font-medium text-ink";

/** To the periods with receipts on either side. */
export function Pager({
	prev,
	next,
	today,
	hrefOf = ownPeriodHref,
}: {
	prev: string | null;
	next: string | null;
	today: number;
	hrefOf?: PeriodHref;
}) {
	return (
		<nav aria-label="Other periods" className="flex justify-between">
			{prev ? (
				<Link to={hrefOf(prev)} replace className={TURN}>
					<BackLine className="size-4" />
					{periodName(prev, today)}
				</Link>
			) : (
				<p className="flex h-12 items-center px-2 text-base-content/70">
					No earlier receipts
				</p>
			)}
			{next && (
				<Link to={hrefOf(next)} replace className={TURN}>
					{periodName(next, today)}
					<GoLine className="size-4" />
				</Link>
			)}
		</nav>
	);
}
