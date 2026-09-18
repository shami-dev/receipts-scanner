import { redirect } from "react-router";
import { RouteErrorBoundary } from "~/components/route-error-boundary";

import type { Route } from "./+types/upload.review";

/**
 * The review page moved to `/inbox/review` when reviews moved out of `/upload`
 * and into the Inbox. Kept as a redirect, query string and all, so an open tab
 * or a bookmarked `/upload/review?token=…` still lands on its receipt.
 */
export function loader({ request }: Route.LoaderArgs) {
	const { search } = new URL(request.url);
	return redirect(`/inbox/review${search}`, 301);
}

/**
 * A tab opened on the old address before the move still posts Save/Discard
 * here, where there is no action. Nothing was saved or discarded, and the
 * review is still in the Inbox — so say that rather than a generic failure.
 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="This review page has moved"
			description="Nothing was saved. Your receipt is still waiting in To review — open it from there."
			to="/inbox"
			label="Go to To review"
		/>
	);
}
