import {
	index,
	layout,
	type RouteConfig,
	route,
} from "@react-router/dev/routes";

export default [
	route("/api/auth/*", "routes/api/auth.ts"),
	route("/api/check-duplicate", "routes/api/check-duplicate.ts"),
	index("routes/marketing.tsx"),
	layout("routes/app/layout.tsx", [
		route("dashboard", "routes/dashboard.tsx"),
		route("upload", "routes/upload.tsx"),
		route("upload/review", "routes/upload.review.tsx"),
	]),
	layout("routes/auth/layout.tsx", [
		route("login", "routes/auth/login.tsx"),
		route("register", "routes/auth/register.tsx"),
		route("forgot-password", "routes/auth/forgot-password.tsx"),
		route("reset-password", "routes/auth/reset-password.tsx"),
	]),
	route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
