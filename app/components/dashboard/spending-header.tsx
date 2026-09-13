import type { ReactNode } from "react";
import { formatCurrency } from "~/lib/format";

interface SpendingHeaderProps {
	/** By category's total — so the figure always equals the sum of its columns. */
	totalCents: number;
	/** What the total was computed from — `3 receipts · 12 items`. */
	caption: string;
	/** Dims the total while a period switch reloads, as `<main>` dims the panels. */
	isReloading: boolean;
	/** The period picker, right-aligned. */
	picker: ReactNode;
}

/**
 * The dashboard's sticky page header: "Spending", the period's total, and the
 * period picker. The total lives here rather than in a panel because it is the
 * page's answer, not By category's — every panel below is a breakdown of it.
 *
 * Pinned directly below the (also sticky) app nav. Breaks out of the layout's
 * `p-4` with `-mx-4 -mt-4` so the border spans the viewport like the nav's; the
 * inner block stays aligned with `<main>`.
 *
 * Below `sm` the total drops to a row of its own under the title and picker
 * (`order-last`; it is still read between them). From `sm` it sits inline, and
 * its caption joins it from `md`. The picker's `ml-auto` keeps it at the right
 * edge in both, and on a row of its own should a long custom-range label ever
 * not fit beside the title.
 *
 * The row is `items-baseline`, so the 2xl title and the xl total share a text
 * baseline instead of being centred against each other; the picker opts out
 * with `self-center`, so its button is not dragged onto that baseline.
 */
export function SpendingHeader({
	totalCents,
	caption,
	isReloading,
	picker,
}: SpendingHeaderProps) {
	return (
		<header className="-mx-4 -mt-4 sticky top-(--app-nav-h) z-30 mb-4 border-hairline border-b bg-base-100 px-4">
			<div className="mx-auto flex max-w-7xl flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
				<h1 className="font-semibold text-2xl tracking-tight">Spending</h1>
				<p
					className={`order-last basis-full transition-opacity sm:order-none sm:basis-auto ${
						isReloading ? "opacity-60" : ""
					}`}
				>
					<span className="sr-only">Total spent: </span>
					<span className="font-mono font-semibold text-xl tabular-nums">
						{formatCurrency(totalCents)}
					</span>
					<span className="ml-2 hidden text-base-content/70 text-xs md:inline">
						{caption}
					</span>
				</p>
				<div className="ml-auto self-center">{picker}</div>
			</div>
		</header>
	);
}
