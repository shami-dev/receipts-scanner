import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, Outlet } from "react-router";
import { describe, expect, it } from "vitest";
import type { AuthAnswer, AuthFormKind } from "~/lib/auth-fields";
import { AuthAlert, AuthForm, fieldToFocus, withoutField } from "./auth-form";

/**
 * Server-rendered markup only: this repo has no DOM environment, so checking
 * before sending, and where the focus goes, were tried in a browser.
 */
function render(
	kind: AuthFormKind,
	{ answer, email = "" }: { answer?: AuthAnswer; email?: string } = {},
): string {
	const Stub = createRoutesStub([
		{
			path: "/",
			Component: () => (
				<Outlet context={{ email, onEmail: () => undefined, isNext: false }} />
			),
			children: [
				{
					index: true,
					Component: () => (
						<AuthForm
							kind={kind}
							answer={answer}
							button="Send"
							pendingButton="Sending…"
							token="t0k3n"
						/>
					),
				},
			],
		},
	]);
	return renderToStaticMarkup(<Stub />);
}

const inputNames = (html: string) =>
	[...html.matchAll(/<input[^>]* name="([^"]+)"/g)].map(([, name]) => name);

describe("AuthForm", () => {
	it("has the fields of its page", () => {
		expect(inputNames(render("register"))).toEqual([
			"token",
			"name",
			"email",
			"password",
		]);
		expect(inputNames(render("reset"))).toEqual(["token", "password"]);
	});

	// What a browser or a password manager goes by to fill an account in.
	it("tells password managers which password it asks for", () => {
		const login = render("login");
		expect(login).toContain('autoComplete="username"');
		expect(login).toContain('autoComplete="current-password"');
		expect(render("register")).toContain('autoComplete="new-password"');
		expect(render("reset")).toContain('autoComplete="new-password"');
	});

	it("starts with the email typed on the page before", () => {
		expect(render("forgot", { email: "sam@example.com" })).toContain(
			'value="sam@example.com"',
		);
	});

	it("marks both fields of a wrong pair, and says it once", () => {
		const html = render("login", {
			answer: { error: "Wrong email or password", isWrongPair: true },
		});
		expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
		expect(html.match(/Wrong email or password/g)).toHaveLength(1);
	});

	it("ties an error to its field", () => {
		const html = render("register", {
			answer: { fields: { password: "Use at least 8 characters" } },
		});
		expect(html.match(/aria-invalid="true"/g)).toHaveLength(1);
		expect(html).toContain('aria-describedby="password-note"');
		expect(html).toMatch(/id="password-note"[^>]*>Use at least 8 characters/);
	});

	it("says a field's error in the alert as well", () => {
		const html = render("forgot", {
			answer: { fields: { email: "Enter your email" } },
		});
		expect(html).toMatch(/role="alert"><p class="sr-only">Enter your email</);
	});

	it("offers to sign in with an email that has an account", () => {
		const html = render("register", {
			answer: {
				fields: { email: "This email has an account." },
				hasAccount: true,
			},
		});
		expect(html).toMatch(/This email has an account\.<a [^>]*href="\/login"/);
	});
});

describe("AuthAlert", () => {
	it("keeps its region when there is nothing to say", () => {
		const html = renderToStaticMarkup(<AuthAlert>{undefined}</AuthAlert>);
		expect(html).toBe('<div role="alert"></div>');
	});
});

describe("fieldToFocus", () => {
	it("is the first field that is wrong, as the form shows them", () => {
		expect(
			fieldToFocus("register", { fields: { password: "x", email: "x" } }),
		).toBe("email");
	});

	it("is the password of a wrong pair, and none when no field is wrong", () => {
		expect(fieldToFocus("login", { error: "x", isWrongPair: true })).toBe(
			"password",
		);
		expect(fieldToFocus("login", { error: "Too many attempts" })).toBeNull();
	});
});

describe("withoutField", () => {
	it("drops what was said about a field being corrected, and about the whole", () => {
		expect(
			withoutField(
				{ error: "x", isWrongPair: true, fields: { email: "a", name: "b" } },
				"email",
			),
		).toEqual({ fields: { name: "b" } });
	});
});
