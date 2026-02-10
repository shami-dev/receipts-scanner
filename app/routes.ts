import {
	index,
	layout,
	type RouteConfig,
	route,
} from "@react-router/dev/routes";

export default [
	route("/api/auth/*", "routes/api/auth.ts"),
	index("routes/marketing.tsx"),
	route("dashboard", "routes/dashboard.tsx"),
	route("upload", "routes/upload.tsx"),
	layout("routes/auth/layout.tsx", [
		route("login", "routes/auth/login.tsx"),
		route("register", "routes/auth/register.tsx"),
	]),
	route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
