import {
	index,
	layout,
	type RouteConfig,
	route,
} from "@react-router/dev/routes";

export default [
	route("/api/auth/*", "routes/api/auth.ts"),
	route("/api/check-duplicate", "routes/api/check-duplicate.ts"),
	// Resend Inbound's webhook; answers 404 unless email intake is configured.
	route("/api/inbound-email", "routes/api/inbound-email.ts"),
	// Cookie-only endpoint (no page): the nav theme toggle posts here.
	route("resources/theme", "routes/resources.theme.tsx"),
	// Data-only endpoint (no page): the dashboard's "By subcategory" panel
	// loads a row's products here when it is expanded.
	route(
		"resources/subcategory-items",
		"routes/resources.subcategory-items.tsx",
	),
	// The Flow component galleries. Each loader throws 404 unless
	// `import.meta.env.DEV`, which the production build statically replaces with
	// `false`, so the pages are unreachable in prod. (A conditional entry here
	// would drop the route from `react-router typegen` and break the build.)
	route("dev/flow-a", "routes/dev.flow-a.tsx"),
	route("dev/flow-b", "routes/dev.flow-b.tsx"),
	route("dev/flow-c", "routes/dev.flow-c.tsx"),
	index("routes/marketing.tsx"),
	layout("routes/app/layout.tsx", [
		route("dashboard", "routes/dashboard.tsx"),
		route("inbox", "routes/inbox.tsx"),
		route("inbox/review", "routes/inbox.review.tsx"),
		route("upload", "routes/upload.tsx"),
		// Redirect only: the review page's old address, kept for open tabs and
		// bookmarks.
		route("upload/review", "routes/upload.review.tsx"),
		route("receipts", "routes/receipts.tsx"),
		route("receipts/:id", "routes/receipts.$id.tsx"),
	]),
	layout("routes/auth/layout.tsx", [
		route("login", "routes/auth/login.tsx"),
		route("register", "routes/auth/register.tsx"),
		route("forgot-password", "routes/auth/forgot-password.tsx"),
		route("reset-password", "routes/auth/reset-password.tsx"),
	]),
	route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
