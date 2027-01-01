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
	// Action-only (no page): a toast's Undo posts here, after a save or discard.
	route("to-review/undo", "routes/to-review.undo.ts"),
	// Action-only (no page): the same after deleting a saved receipt.
	route("receipts/undo", "routes/receipts.undo.ts"),
	// Action-only (no page): the account menu's Sign out button posts here.
	route("logout", "routes/logout.ts"),
	// Action-only (no page): the account menu's Delete my account posts here.
	route("account/delete", "routes/account.delete.ts"),
	// No page: a GET opens the read-only demo, a POST leaves it.
	route("demo", "routes/demo.ts"),
	// No page, and only on a preview: an account with receipts to review in it.
	route("demo/try", "routes/demo.try.ts"),
	// The demo's receipt pictures, drawn from its sample data.
	route(
		"resources/demo-receipt/:anchor/:id",
		"routes/resources.demo-receipt.ts",
	),
	// Data-only endpoint (no page): `/upload` counts a running scan's finished
	// receipts here.
	route("resources/scan-progress", "routes/resources.scan-progress.ts"),
	// The Upload components' gallery. Its loader throws 404 unless
	// `import.meta.env.DEV`, which the production build statically replaces with
	// `false`, so the page is unreachable in prod. (A conditional entry here
	// would drop the route from `react-router typegen` and break the build.)
	route("dev/flow-a", "routes/dev.flow-a.tsx"),
	index("routes/marketing.tsx"),
	route("privacy", "routes/privacy.tsx"),
	layout("routes/app/layout.tsx", [
		route("dashboard", "routes/dashboard.tsx"),
		route("prices", "routes/prices.tsx"),
		// The list, and the open receipt over it (on a phone) or beside it.
		route("to-review", "routes/to-review.tsx", [
			route("receipt", "routes/to-review.receipt.tsx"),
		]),
		route("upload", "routes/upload.tsx"),
		// The same: the list, and one receipt over it or beside it.
		route("receipts", "routes/receipts.tsx", [
			route(":id", "routes/receipts.$id.tsx"),
		]),
	]),
	layout("routes/auth/layout.tsx", [
		route("login", "routes/auth/login.tsx"),
		route("register", "routes/auth/register.tsx"),
		route("forgot-password", "routes/auth/forgot-password.tsx"),
		route("reset-password", "routes/auth/reset-password.tsx"),
	]),
	route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
