import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	guestOnlyMiddleware,
	requireUserMiddleware,
} from "~/lib/auth-middleware.server";
import { type SessionUser, userContext } from "~/lib/context";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("~/lib/auth.server", () => ({ auth: { api: { getSession } } }));

const user = {
	id: "user-1",
	name: "Ada",
	email: "ada@example.test",
} as SessionUser;

function args(context: RouterContextProvider) {
	const url = new URL("http://localhost/dashboard");
	return {
		request: new Request(url, { headers: { cookie: "session=abc" } }),
		url,
		pattern: "/dashboard",
		params: {},
		context,
	};
}

const next = () => Promise.resolve(new Response(null));

async function thrownBy(run: () => unknown): Promise<unknown> {
	try {
		await run();
	} catch (error) {
		return error;
	}
	throw new Error("expected the middleware to throw");
}

beforeEach(() => {
	getSession.mockReset();
});

describe("requireUserMiddleware", () => {
	it("puts the signed-in user on context", async () => {
		getSession.mockResolvedValue({ user, session: {} });
		const context = new RouterContextProvider();

		await requireUserMiddleware(args(context), next);

		expect(context.get(userContext)).toBe(user);
		expect(getSession).toHaveBeenCalledOnce();
		const [{ headers }] = getSession.mock.calls[0];
		expect(headers.get("cookie")).toBe("session=abc");
	});

	it("redirects a guest to /login and sets nothing", async () => {
		getSession.mockResolvedValue(null);
		const context = new RouterContextProvider();

		const thrown = await thrownBy(() =>
			requireUserMiddleware(args(context), next),
		);

		expect(thrown).toBeInstanceOf(Response);
		expect((thrown as Response).status).toBe(302);
		expect((thrown as Response).headers.get("location")).toBe("/login");
		expect(() => context.get(userContext)).toThrow();
	});
});

describe("guestOnlyMiddleware", () => {
	it("lets a guest through", async () => {
		getSession.mockResolvedValue(null);

		await expect(
			guestOnlyMiddleware(args(new RouterContextProvider()), next),
		).resolves.toBeUndefined();
	});

	it("redirects a signed-in user to /dashboard", async () => {
		getSession.mockResolvedValue({ user, session: {} });

		const thrown = await thrownBy(() =>
			guestOnlyMiddleware(args(new RouterContextProvider()), next),
		);

		expect(thrown).toBeInstanceOf(Response);
		expect((thrown as Response).headers.get("location")).toBe("/dashboard");
	});
});

describe("auth layout wiring", () => {
	it("keeps a loader so client navigations reach the guest-only middleware", async () => {
		// Server middleware runs on a client navigation only if a matched route
		// has a loader; none of the auth pages does, so the layout's must stay.
		const layout = await import("~/routes/auth/layout");

		expect(layout.middleware).toContain(guestOnlyMiddleware);
		expect(typeof layout.loader).toBe("function");
	});
});
