import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("~/lib/auth.server", () => ({ auth: { api: { getSession } } }));

import { isSignedIn } from "./is-signed-in.server";

const request = new Request("http://localhost/privacy");

describe("isSignedIn", () => {
	beforeEach(() => getSession.mockReset());

	it("goes by the session", async () => {
		getSession.mockResolvedValueOnce({ user: { id: "sam" } });
		expect(await isSignedIn(request)).toBe(true);
		getSession.mockResolvedValueOnce(null);
		expect(await isSignedIn(request)).toBe(false);
	});

	it("reads a failed lookup as signed out, so the page still shows", async () => {
		getSession.mockRejectedValueOnce(new Error("no database"));
		expect(await isSignedIn(request)).toBe(false);
	});
});
