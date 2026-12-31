import { useLocation, useNavigation } from "react-router";
import { pageChangeTarget } from "~/lib/app-shell";

/**
 * The app's one loading indicator for a move to another page: a coloured
 * barcode rolling by along the top of the window (see `pageChangeTarget` for
 * when it shows, and when a page keeps its own in-place state instead).
 *
 * It fades in only after 150ms, all in CSS: a transition delay on the way in
 * and none on the way out, so a page that lands sooner (or comes from the
 * loader cache) never shows it. Under reduced motion the bars stand still.
 */
export function PageLoadingBar() {
	const { pathname } = useLocation();
	const loading = pageChangeTarget(useNavigation(), pathname) !== null;
	return (
		<div
			role="progressbar"
			aria-label="Loading page"
			className={`load-line pointer-events-none fixed inset-x-0 top-0 z-70 h-[5px] transition-[opacity,visibility] ${
				loading
					? "visible opacity-100 delay-150 duration-150"
					: "invisible opacity-0 duration-200"
			}`}
		/>
	);
}
