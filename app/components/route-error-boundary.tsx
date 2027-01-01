import { isRouteErrorResponse, Link } from "react-router";
import { POSTER_BUTTON_PRIMARY, Poster } from "~/components/ui/poster";

type RouteErrorBoundaryProps = {
	error: unknown;
	/** What failed, in the user's terms — not the exception's. */
	title: string;
	/** What they can do about it. */
	description: string;
	/** Where the "way out" button goes. */
	to: string;
	label: string;
	/** In a page beside its list, which is the `main` already. */
	isPane?: boolean;
};

/**
 * The body of a route-level `ErrorBoundary`.
 *
 * Without one, a thrown loader or action error climbs to the boundary in
 * `root.tsx`, which replaces the entire document: a failed extraction on
 * `/upload` took the navbar and every way out of the page with it. A boundary
 * exported by a child of the app layout renders in the `<Outlet />` instead,
 * so the shell survives and the user can navigate away.
 *
 * Details are deliberately generic in production — an error from a loader can
 * carry a database URL or a provider's response — and the stack is shown only
 * in development, matching the root boundary.
 */
export function RouteErrorBoundary({
	error,
	title,
	description,
	to,
	label,
	isPane = false,
}: RouteErrorBoundaryProps) {
	const isLost = isRouteErrorResponse(error) && error.status === 404;
	let detail = description;
	let stack: string | undefined;

	if (isRouteErrorResponse(error)) {
		detail = error.statusText || description;
	} else if (import.meta.env.DEV && error instanceof Error) {
		detail = error.message;
		stack = error.stack;
	}

	const poster = (
		<div className="mx-auto max-w-lg">
			<Poster
				scene={isLost ? "lost" : "unplugged"}
				heading={isPane ? "h2" : "h1"}
				title={isLost ? "Page not found" : title}
				text={detail}
			>
				<Link to={to} className={`btn ${POSTER_BUTTON_PRIMARY}`}>
					{label}
				</Link>
			</Poster>
			{stack && <ErrorStack stack={stack} />}
		</div>
	);
	if (isPane) return poster;
	return (
		<main className="-mx-3 -my-4 min-h-[calc(100dvh-var(--bars))] bg-band px-3 py-8 sm:-mx-4">
			{poster}
		</main>
	);
}

/** Where it broke. Only while developing. */
export function ErrorStack({ stack }: { stack: string }) {
	return (
		<pre className="mt-4 overflow-x-auto rounded-key bg-card p-4 text-xs">
			<code>{stack}</code>
		</pre>
	);
}
