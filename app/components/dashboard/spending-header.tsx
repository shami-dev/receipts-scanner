import type { ReactNode } from "react";
import { formatCurrency } from "~/lib/format";

interface SpendingHeaderProps {
	/** The period's name — "September spending". */
	title: string;
	/** By category's total — so the figure always equals the sum of its bars. */
	totalCents: number;
	/** What the total was computed from — "1-17 Sep 2026 · 3 receipts · 10 items". */
	caption: string;
	/** Dims the total while a period switch reloads, as `<main>` dims the panels. */
	isReloading: boolean;
	/** The period picker, right-aligned. */
	picker: ReactNode;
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
}: SpendingHeaderProps) {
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
			</div>
		</header>
	);
}
