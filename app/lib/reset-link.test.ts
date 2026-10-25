import { describe, expect, it } from "vitest";
import { resetLinkOrigin, resetPasswordLink } from "./reset-link";

describe("resetPasswordLink", () => {
	it("is an absolute link to the token endpoint", () => {
		expect(resetPasswordLink("https://app.test", "tok123")).toBe(
			"https://app.test/api/auth/reset-password/tok123?callbackURL=%2Freset-password",
		);
	});

	it("escapes the token", () => {
		expect(resetPasswordLink("https://app.test", "a/b?c")).toContain(
			"/reset-password/a%2Fb%3Fc?",
		);
	});
});

describe("resetLinkOrigin", () => {
	const requestUrl = "https://evil.example/forgot-password";

	it("prefers the configured URL, and keeps only its origin", () => {
		expect(
			resetLinkOrigin({
				configured: "https://app.test/some/path",
				vercelEnv: "production",
				requestUrl,
			}),
		).toBe("https://app.test");
	});

	it("uses Vercel's production host, not the request, in production", () => {
		expect(
			resetLinkOrigin({
				vercelEnv: "production",
				vercelProductionHost: "app.vercel.test",
				requestUrl,
			}),
		).toBe("https://app.vercel.test");
	});

	it("has no origin in production when nothing is configured", () => {
		expect(resetLinkOrigin({ vercelEnv: "production", requestUrl })).toBeNull();
	});

	it("falls back to the request outside production", () => {
		expect(
			resetLinkOrigin({ requestUrl: "http://localhost:5173/forgot-password" }),
		).toBe("http://localhost:5173");
	});
});
