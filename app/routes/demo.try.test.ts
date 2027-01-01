import { afterEach, describe, expect, it, vi } from "vitest";

/** Accounts to try things out in are for previews: never for the real app. */

const { signUpEmail, signOut, createVerificationValue } = vi.hoisted(() => ({
	signUpEmail: vi.fn(),
	signOut: vi.fn(async () => ({
		headers: new Headers({ "Set-Cookie": "session=" }),
	})),
	createVerificationValue: vi.fn(async () => undefined),
}));
vi.mock("~/lib/auth.server", () => ({
	auth: {
		api: { signUpEmail, signOut },
		$context: Promise.resolve({ internalAdapter: { createVerificationValue } }),
	},
}));
vi.mock("~/lib/demo.server", () => ({
	withDemoEnded: async (headers: Headers) => headers,
}));
const { addSampleReceipts, addSampleReviews } = vi.hoisted(() => ({
	addSampleReceipts: vi.fn(async () => undefined),
	addSampleReviews: vi.fn(async () => undefined),
}));
vi.mock("~/lib/demo-data.server", () => ({
	addSampleReceipts,
	addSampleReviews,
}));
const { database } = vi.hoisted(() => ({ database: { isRemote: false } }));
vi.mock("../../db/config", () => ({ resolveDbConfig: () => database }));

import { loader } from "./demo.try";

type LoaderArgs = Parameters<typeof loader>[0];

const open = (search = "") =>
	loader({
		request: new Request(`http://localhost/demo/try${search}`),
	} as Partial<LoaderArgs> as LoaderArgs);

afterEach(() => {
	vi.unstubAllEnvs();
	vi.clearAllMocks();
});

describe("/demo/try", () => {
	it.each([
		"production",
		"development",
		undefined,
	])("isn't there on a %s deployment", async (target) => {
		vi.stubEnv("DEV", false);
		vi.stubEnv("VERCEL_ENV", target);
		await expect(open()).rejects.toMatchObject({ status: 404 });
		expect(signUpEmail).not.toHaveBeenCalled();
	});

	it("isn't there on a dev server that uses the real database", async () => {
		vi.stubEnv("DEV", true);
		vi.stubEnv("VERCEL_ENV", undefined);
		database.isRemote = true;
		await expect(open()).rejects.toMatchObject({ status: 404 });
		expect(signUpEmail).not.toHaveBeenCalled();
	});

	it("signs a preview's visitor in to an account with receipts to review", async () => {
		vi.stubEnv("DEV", false);
		vi.stubEnv("VERCEL_ENV", "preview");
		signUpEmail.mockResolvedValueOnce({
			headers: new Headers({ "Set-Cookie": "session=1" }),
			response: { user: { id: "new" } },
		});
		const response = await open();
		expect(response.headers.get("Location")).toBe("/to-review");
		expect(response.headers.get("Set-Cookie")).toBe("session=1");
		expect(addSampleReviews).toHaveBeenCalledWith("new");
	});

	it("opens Receipts with saved ones when asked to", async () => {
		vi.stubEnv("DEV", false);
		vi.stubEnv("VERCEL_ENV", "preview");
		signUpEmail.mockResolvedValueOnce({
			headers: new Headers(),
			response: { user: { id: "new" } },
		});
		const response = await open("?page=receipts");
		expect(response.headers.get("Location")).toBe("/receipts");
		expect(addSampleReceipts).toHaveBeenCalledWith("new");
		expect(addSampleReviews).not.toHaveBeenCalled();
	});

	it("has both saved and waiting receipts for the export", async () => {
		vi.stubEnv("DEV", false);
		vi.stubEnv("VERCEL_ENV", "preview");
		signUpEmail.mockResolvedValueOnce({
			headers: new Headers(),
			response: { user: { id: "new" } },
		});
		const response = await open("?page=export");
		expect(response.headers.get("Location")).toBe("/receipts");
		expect(addSampleReceipts).toHaveBeenCalledWith("new");
		expect(addSampleReviews).toHaveBeenCalledWith("new");
	});

	it("opens Upload with an empty account when asked to", async () => {
		vi.stubEnv("DEV", false);
		vi.stubEnv("VERCEL_ENV", "preview");
		signUpEmail.mockResolvedValueOnce({
			headers: new Headers(),
			response: { user: { id: "new" } },
		});
		const response = await open("?page=upload");
		expect(response.headers.get("Location")).toBe("/upload");
		expect(addSampleReceipts).not.toHaveBeenCalled();
		expect(addSampleReviews).not.toHaveBeenCalled();
	});

	it("opens the link from a reset email, signed out, when asked to", async () => {
		vi.stubEnv("DEV", false);
		vi.stubEnv("VERCEL_ENV", "preview");
		signUpEmail.mockResolvedValueOnce({
			headers: new Headers({ "Set-Cookie": "session=1" }),
			response: { user: { id: "new" } },
		});
		const response = await open("?page=password");
		const link = response.headers.get("Location") ?? "";
		const token =
			/^http:\/\/localhost\/api\/auth\/reset-password\/([^/?]+)\?/.exec(
				link,
			)?.[1];
		expect(createVerificationValue).toHaveBeenCalledWith(
			expect.objectContaining({
				identifier: `reset-password:${token}`,
				value: "new",
			}),
		);
		expect(response.headers.get("Set-Cookie")).toBe("session=");
	});
});
