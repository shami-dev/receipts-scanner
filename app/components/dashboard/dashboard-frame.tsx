import type { ReactNode } from "react";

/** Carries the tint from the column out to the window's left edge on a wide screen. */
const TINT_BLEED =
	"lg:before:absolute lg:before:inset-y-0 lg:before:right-full lg:before:w-screen lg:before:bg-slip-ground";

/**
 * The dashboard's page: a receipt slip on a tinted ground, and plain lists
 * beside it.
 *
 * From `lg` the tint is a column down the left and the lists take the rest.
 * Below it everything stacks, full width, and the title row alone stays pinned
 * to the top of the window — which is why it is a sibling of the lists rather
 * than part of the slip's column: a sticky element stops at its parent's end.
 *
 * Breaks out of the app layout's inset (`px-3 pt-4`, `px-4` from `sm`) so the
 * tint meets the nav and the window's edges.
 */
export function DashboardFrame({
	title,
	picker,
	slip,
	isReloading = false,
	children,
}: {
	title: string;
	picker: ReactNode;
	slip: ReactNode;
	/** Dims the figures while a period switch loads; the title row stays as it is. */
	isReloading?: boolean;
	children: ReactNode;
}) {
	const dim = `transition-opacity ${isReloading ? "opacity-60" : ""}`;
	return (
		<main
			aria-busy={isReloading}
			// The tint reaches the foot of a short page.
			className="-mx-3 -mt-4 text-pretty sm:-mx-4 md:-mb-4 lg:min-h-[calc(100dvh-var(--bars))]"
		>
			<div className="mx-auto max-w-7xl lg:grid lg:min-h-[inherit] lg:grid-cols-[27rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] xl:grid-cols-[32rem_minmax(0,1fr)]">
				<header
					className={`sticky top-(--head) z-30 lg:top-auto flex items-center justify-between gap-4 bg-slip-ground px-4 py-3 lg:relative lg:z-20 lg:px-8 lg:pt-8 lg:pb-6 xl:px-10 ${TINT_BLEED}`}
				>
					{/* Gives way before the picker does. */}
					<h1 className="shrink-[99] font-semibold text-lg tracking-[-0.01em] lg:text-xl">
						{title}
					</h1>
					{picker}
				</header>
				<div
					className={`bg-slip-ground px-4 pt-1 pb-8 lg:relative lg:px-8 lg:pt-0 lg:pb-14 xl:px-10 ${TINT_BLEED}`}
				>
					<div className={`flex justify-center ${dim}`}>{slip}</div>
				</div>
				{/* The line between the two is this side's, so it draws over the page's
				 * ground: a hairline is translucent, and darker over the tint. */}
				<div
					className={`flex flex-col gap-7 border-hairline border-t px-4 pt-5 pb-2 md:pb-14 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:gap-8 lg:border-t-0 lg:border-l lg:px-10 lg:pt-6 ${dim}`}
				>
					{children}
				</div>
			</div>
		</main>
	);
}

/** Lists side by side where two fit at 300px each, else stacked. */
export function ListColumns({ children }: { children: ReactNode }) {
	return (
		<div className="grid grid-cols-[repeat(auto-fit,minmax(min(18.75rem,100%),1fr))] items-start gap-x-12 gap-y-7 lg:gap-y-8">
			{children}
		</div>
	);
}
