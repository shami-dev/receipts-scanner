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
	// The next run of an email with more attachments than one run scans;
	// called only by this deployment, with a one-time key.
	route("/api/inbound-email/continue", "routes/api/inbound-email-continue.ts"),
	// Cookie-only endpoint (no page): the nav theme toggle posts here.
	route("resources/theme", "routes/resources.theme.tsx"),
	// Action-only (no page): the email-arrival notice's close button posts here.
	route("resources/email-seen", "routes/resources.email-seen.tsx"),
	// Data-only endpoint (no page): the menu's "Forward by email" reads and
	// replaces the receipts address here.
	route("resources/receipts-address", "routes/resources.receipts-address.ts"),
	// Action-only (no page): the account menu's Sign out button posts here.
	route("logout", "routes/logout.ts"),
	// Action-only (no page): the account menu's Delete my account posts here.
	route("account/delete", "routes/account.delete.ts"),
	// No page: a GET opens the read-only demo, a POST leaves it.
	route("demo", "routes/demo.ts"),
	// The demo's receipt pictures, drawn from its sample data.
	route(
		"resources/demo-receipt/:anchor/:id",
		"routes/resources.demo-receipt.ts",
	),
	// Data-only endpoint (no page): `/upload` counts a running scan's finished
	// receipts here.
	route("resources/scan-progress", "routes/resources.scan-progress.ts"),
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
	route("privacy", "routes/privacy.tsx"),
	layout("routes/app/layout.tsx", [
		route("dashboard", "routes/dashboard.tsx"),
		route("prices", "routes/prices.tsx"),
		route("to-review", "routes/to-review.tsx"),
		route("to-review/receipt", "routes/to-review.receipt.tsx"),
		route("upload", "routes/upload.tsx"),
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
