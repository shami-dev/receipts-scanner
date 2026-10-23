import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AuthFormError, isNewFailure } from "./auth-form";

/**
 * Server-rendered markup only, as in `components/ui/banner.test.tsx` — this
 * repo has no DOM environment, so the clear-and-focus effect itself was checked
 * in a browser. What's pinned here: the error is absent while an attempt is in
 * flight (so the next identical result mounts fresh) inside a region that is
 * always present, and which action results count as a new failure.
 */
describe("AuthFormError", () => {
	it("shows the error once the attempt has settled", () => {
		const html = renderToStaticMarkup(
			<AuthFormError error="Invalid email or password" pending={false} />,
		);
		expect(html).toContain("Invalid email or password");
	});

	it("keeps the alert region mounted but empty while the next attempt is in flight", () => {
		const html = renderToStaticMarkup(
			<AuthFormError error="Invalid email or password" pending />,
		);
		expect(html).not.toContain("Invalid email or password");
		expect(html).toContain('role="alert"');
	});

	it("announces through one live region, not two", () => {
		const html = renderToStaticMarkup(
			<AuthFormError error="Invalid email or password" pending={false} />,
		);
		expect(html).not.toContain("<output");
	});

	it("hides the empty region from the form's spacing", () => {
		const html = renderToStaticMarkup(
			<AuthFormError error={undefined} pending={false} />,
		);
		expect(html).toContain("empty:hidden");
	});
});

describe("isNewFailure", () => {
	const first = { error: "Invalid password" };
	// Same text, new object: what React Router returns for a second attempt.
	const second = { error: "Invalid password" };

	it("counts a failed result that has settled", () => {
		expect(isNewFailure(first, undefined, false)).toBe(true);
	});

	it("counts a second identical error, because it is a new result", () => {
		expect(isNewFailure(second, first, false)).toBe(true);
	});

	it("does not count the result already handled", () => {
		expect(isNewFailure(first, first, false)).toBe(false);
	});

	it("waits while an attempt is in flight, so an abandoned one never re-fires", () => {
		expect(isNewFailure(second, first, true)).toBe(false);
	});

	it("ignores no result and results without an error", () => {
		expect(isNewFailure(undefined, first, false)).toBe(false);
		expect(isNewFailure({}, first, false)).toBe(false);
	});
});
