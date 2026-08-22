import { isRouteErrorResponse, Link } from "react-router";

type RouteErrorBoundaryProps = {
	error: unknown;
	/** What failed, in the user's terms — not the exception's. */
	title: string;
	/** What they can do about it. */
	description: string;
	/** Where the "way out" button goes. */
	to: string;
	label: string;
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
}: RouteErrorBoundaryProps) {
	let heading = title;
	let detail = description;
	let stack: string | undefined;

	if (isRouteErrorResponse(error)) {
		heading = error.status === 404 ? "Not found" : title;
		detail = error.statusText || description;
	} else if (import.meta.env.DEV && error instanceof Error) {
		detail = error.message;
		stack = error.stack;
	}

	return (
		<main className="container mx-auto">
			<div className="card bg-base-200">
				<div className="card-body items-start gap-4">
					<h1 className="card-title text-2xl">{heading}</h1>
					<p className="text-base-content/70">{detail}</p>
					{stack && (
						<pre className="w-full overflow-x-auto rounded-lg bg-base-300 p-4 text-xs">
							<code>{stack}</code>
						</pre>
					)}
					<Link to={to} className="btn btn-primary">
						{label}
					</Link>
				</div>
			</div>
		</main>
	);
}
