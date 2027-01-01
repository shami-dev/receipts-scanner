import { expect, it, vi } from "vitest";

/** Where Undo leads, by whether the receipt could still be brought back. */

const { undoDeletion } = vi.hoisted(() => ({
	undoDeletion: vi.fn(async (_userId: string, _id: string) => true),
}));
vi.mock("~/lib/receipt-removal.server", () => ({ undoDeletion }));
vi.mock("~/lib/require-user.server", () => ({
	requireUser: async () => ({ id: "user-1" }),
}));

import { action } from "./receipts.undo";

type ActionArgs = Parameters<typeof action>[0];

async function undo(fields: Record<string, string>) {
	const request = new Request("http://localhost/receipts/undo", {
		method: "POST",
		body: new URLSearchParams(fields),
	});
	// Only `request` is read.
	const answer = await action({
		request,
	} as Partial<ActionArgs> as ActionArgs);
	return answer instanceof Response ? answer.headers.get("Location") : null;
}

it("opens the receipt over the list it was deleted from", async () => {
	expect(await undo({ receipt: "r1", list: "?period=2026-11&x=1" })).toBe(
		"/receipts/r1?period=2026-11",
	);
	expect(undoDeletion).toHaveBeenCalledWith("user-1", "r1");
	expect(await undo({ receipt: "r1" })).toBe("/receipts/r1");
});

it("goes to the list when it is too late", async () => {
	undoDeletion.mockResolvedValueOnce(false);
	expect(await undo({ receipt: "r1" })).toBe("/receipts");
});

it("turns away a request that names none", async () => {
	expect(await undo({})).toBeNull();
});
