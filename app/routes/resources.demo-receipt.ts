import { demoPictureAt } from "~/lib/demo-picture.server";

import type { Route } from "./+types/resources.demo-receipt";

/**
 * The picture of one sample receipt. Open to anyone, like the demo itself: it
 * is drawn from the sample data in code and never reads the database.
 */
export function loader({ params }: Route.LoaderArgs) {
	const svg = demoPictureAt(params.anchor, params.id);
	if (svg === null) {
		throw new Response("Not Found", { status: 404 });
	}
	return new Response(svg, {
		headers: {
			"Content-Type": "image/svg+xml; charset=utf-8",
			// The address says which week it shows, so only a change to the
			// samples themselves makes a copy stale, for an hour at most.
			"Cache-Control": "public, max-age=3600",
			// "Open" shows the file on its own, where an SVG is a document.
			"Content-Security-Policy": "default-src 'none'",
			"X-Content-Type-Options": "nosniff",
		},
	});
}
