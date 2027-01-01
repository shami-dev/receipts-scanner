import { beforeEach, describe, expect, it, vi } from "vitest";

/** Where Undo leads, by what could still be brought back. */

const { undoReviews } = vi.hoisted(() => ({
	undoReviews: vi.fn(async (tokens: string[], _userId: string) => tokens),
}));
vi.mock("~/lib/review-outcome.server", () => ({ undoReviews }));
vi.mock("~/lib/require-user.server", () => ({
	requireUser: async () => ({ id: "user-1" }),
}));

import { readFlash } from "~/lib/flash.server";
import { action } from "./to-review.undo";

type ActionArgs = Parameters<typeof action>[0];

async function undo(...tokens: string[]) {
	const request = new Request("http://localhost/to-review/undo", {
		method: "POST",
		body: new URLSearchParams(tokens.map((token) => ["token", token])),
	});
	// Only `request` is read.
	return action({ request } as Partial<ActionArgs> as ActionArgs);
}

const locationOf = (answer: Awaited<ReturnType<typeof undo>>) =>
	answer instanceof Response ? answer.headers.get("Location") : null;

beforeEach(() => undoReviews.mockClear());

describe("undoing reviews", () => {
	it("opens the one that came back", async () => {
		expect(locationOf(await undo("a"))).toBe("/to-review/receipt?token=a");
		expect(undoReviews).toHaveBeenCalledWith(["a"], "user-1");
	});

	it("goes to the list when several did", async () => {
		expect(locationOf(await undo("a", "b"))).toBe("/to-review");
	});

	it("says so when it is too late", async () => {
		undoReviews.mockResolvedValueOnce([]);
		const answer = await undo("a");
		expect(locationOf(answer)).toBe("/to-review");
		const cookie =
			answer instanceof Response
				? (answer.headers.getSetCookie()[0]?.split(";")[0] ?? "")
				: "";
		const { toast } = await readFlash(
			new Request("http://localhost/to-review", { headers: { cookie } }),
		);
		expect(toast?.title).toBe("Too late to undo");
	});

	it("turns away a request that names none", async () => {
		expect(await undo()).toMatchObject({ init: { status: 400 } });
		expect(undoReviews).not.toHaveBeenCalled();
	});
});
