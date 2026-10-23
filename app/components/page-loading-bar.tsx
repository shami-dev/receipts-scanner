import { useLocation, useNavigation } from "react-router";
import { pageChangeTarget } from "~/lib/app-shell";

/**
 * The app's one loading indicator for a move to another page: a thin moving
 * bar along the nav's bottom edge (see `pageChangeTarget` for when it shows,
 * and when a page keeps its own in-place state instead).
 *
 * daisyUI's indeterminate `progress`, thinned to 2px with no track and inked
 * `text-primary` (the stripe is `currentColor`; `progress-*` tones are status
 * roles, kept to `components/ui/`). It fades in only after 150ms, all in CSS:
 * a transition delay on the way in and none on the way out, so a page that
 * lands sooner (or comes from the loader cache) never shows it. Under reduced
 * motion daisyUI stops the sweep, and the bar fills the width as a still line
 * instead of a stalled stripe.
 *
 * A zero-height sticky strip, placed right after the nav: at rest it sits on
 * the nav's bottom rule, and once the nav has scrolled away it pins to the
 * top of the viewport, so a link far down a long page still shows it. `top-px`
 * keeps the 2px bar whole when pinned. Above the dashboard's sticky header
 * (`z-30`), below popovers and toasts (`z-50`).
 */
export function PageLoadingBar() {
	const { pathname } = useLocation();
	const loading = pageChangeTarget(useNavigation(), pathname) !== null;
	return (
		<div className="sticky top-px z-40 h-0">
			<progress
				aria-label="Loading page"
				className={`progress absolute inset-x-0 -top-px h-0.5 rounded-none bg-transparent transition-[opacity,visibility] [animation-duration:2s] text-primary motion-reduce:bg-current motion-reduce:bg-none ${
					loading
						? "visible opacity-100 delay-150 duration-150"
						: "invisible opacity-0 duration-200"
				}`}
			/>
		</div>
	);
}
