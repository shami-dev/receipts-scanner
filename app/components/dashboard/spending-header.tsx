import type { ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon, EqualsIcon } from "~/components/icons";
import { formatCurrency } from "~/lib/format";
import type { ComparisonHeadline } from "~/lib/period-comparison";

interface SpendingHeaderProps {
	/** The period's name — "September spending". */
	title: string;
	/** By category's total — so the figure always equals the sum of its bars. */
	totalCents: number;
	/** What the total was computed from — "1-17 Sept 2026 · 3 receipts · 10 items". */
	caption: string;
	/** Dims the total while a period switch reloads, as `<main>` dims the panels. */
	isReloading: boolean;
	/** The period picker, right-aligned. */
	picker: ReactNode;
	/**
	 * The difference from the equivalent period, and how many receipts each
	 * side rests on, in a box under the total on a phone; from `sm` "Monthly
	 * spending" says it. `null` with nothing to compare.
	 */
	headline?: ComparisonHeadline | null;
}

/**
 * The dashboard's sticky page header: the period's name, its total, and the
 * period picker. The total lives here rather than in a panel because it is the
 * page's answer, not By category's — every panel below is a breakdown of it.
 *
 * Sits below the app nav and pins to the top of the viewport once the nav
 * has scrolled away. Breaks out of the layout's
 * inset with a matching negative margin (`-mx-3 -mt-4` below `sm`, `-mx-4
 * -mt-4` from it) so the border spans the viewport like the nav's; the inner
 * block stays aligned with `<main>`.
 *
 * Title and picker share a row, the total sits large underneath, and the
 * caption trails it in the muted, small reading a figure's basis gets
 * elsewhere on the dashboard — below it on a phone, beside it (baseline
 * aligned) from `sm`.
 */
export function SpendingHeader({
	title,
	totalCents,
	caption,
	isReloading,
	picker,
	headline = null,
}: SpendingHeaderProps) {
	const Icon = headline
		? { above: ArrowUpIcon, below: ArrowDownIcon, same: EqualsIcon }[
				headline.kind
			]
		: null;
	return (
		<header className="-mx-3 -mt-4 sticky top-0 z-30 mb-4 border-hairline border-b bg-base-100 px-3 sm:-mx-4 sm:px-4">
			<div className="mx-auto max-w-7xl py-3">
				<div className="flex items-center gap-x-4">
					<h1 className="font-semibold text-lg tracking-tight sm:text-xl">
						{title}
					</h1>
					<div className="ml-auto">{picker}</div>
				</div>
				<div className="sm:flex sm:items-baseline sm:gap-x-2">
					<p
						className={`mt-1 transition-opacity ${isReloading ? "opacity-60" : ""}`}
					>
						<span className="sr-only">Total spent: </span>
						<span className="font-mono font-semibold text-2xl tabular-nums sm:text-3xl">
							{formatCurrency(totalCents)}
						</span>
					</p>
					<p className="mt-1 text-base-content/70 text-sm">{caption}</p>
				</div>
				{headline && Icon && (
					<div
						className={`mt-2 flex items-start gap-3 rounded-field bg-primary/10 px-3 py-2 transition-opacity sm:hidden ${
							isReloading ? "opacity-60" : ""
						}`}
					>
						<span className="flex h-6 shrink-0 items-center">
							<Icon aria-hidden className="h-5 w-5 text-primary" />
						</span>
						<div>
							<p className="text-pretty font-semibold text-primary text-sm">
								{headline.sentence}
							</p>
							<p className="text-pretty text-sm">{headline.counts}</p>
							<p className="text-pretty text-base-content/70 text-xs">
								{headline.detail}
							</p>
						</div>
					</div>
				)}
			</div>
		</header>
	);
}
