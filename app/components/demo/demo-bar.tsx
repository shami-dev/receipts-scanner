import { Link } from "react-router";
import { ExitDemoForm } from "~/components/demo/exit-demo-form";

/**
 * Says on every app page that these are sample receipts, with the two ways
 * out. It sits in the page above the nav and scrolls away with it, so it never
 * competes with what is pinned: the dashboard header at the top, the Upload
 * button, toasts and the review's bottom bar. Create account is outlined, like
 * the nav's Upload, so each page keeps its own one filled button.
 */
export function DemoBar() {
	return (
		<aside
			aria-label="Demo"
			className="border-hairline border-b bg-wash px-3 py-2 sm:px-4"
		>
			<div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-1">
				{/* Balanced, so a phone breaks it into two even rows; the buttons
				 * wrap below it on one too narrow even for that. */}
				<p className="grow basis-28 text-balance text-xs sm:text-sm">
					You&apos;re viewing sample receipts
				</p>
				<div className="flex shrink-0 items-center gap-1 sm:gap-2">
					<ExitDemoForm className="btn btn-ghost btn-sm max-sm:px-2" />
					<Link to="/register" className="btn btn-outline btn-sm max-sm:px-2">
						Create account
					</Link>
				</div>
			</div>
		</aside>
	);
}
