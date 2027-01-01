import { data, redirect } from "react-router";
import { describe, expect, it, vi } from "vitest";

/**
 * `clientAction` turns a Save or Discard whose answer never arrived (iOS
 * Safari drops the request when the user switches apps; the server finishes it
 * anyway) into a "result unknown" notice, and leaves every answer the server
 * did give alone. Server modules are stubbed: only the client wrapper is under
 * test.
 */

vi.mock("~/lib/flash.server", () => ({}));
vi.mock("~/lib/pending-receipt.server", () => ({}));
vi.mock("~/lib/receipts.server", () => ({}));
vi.mock("~/lib/review-opening.server", () => ({}));
vi.mock("~/lib/review-outcome.server", () => ({}));

const { clientAction } = await import("./to-review.receipt");

type ClientActionArgs = Parameters<typeof clientAction>[0];

function args(
	fields: Record<string, string>,
	serverAction: () => Promise<unknown>,
	init: { aborted?: boolean } = {},
): ClientActionArgs {
	const controller = new AbortController();
	if (init.aborted) controller.abort();
	const request = new Request("http://localhost/to-review/receipt?token=t", {
		method: "POST",
		body: new URLSearchParams(fields),
		signal: controller.signal,
	});
	// Only `request` and `serverAction` are read; the rest of the args object
	// is router plumbing this wrapper never touches.
	return {
		request,
		serverAction,
	} as Partial<ClientActionArgs> as ClientActionArgs;
}

const SAVE = { intent: "save", token: "t", draft: "{}" };
const DISCARD = { intent: "discard", token: "t" };

function dropped() {
	return async () => {
		throw new TypeError("Load failed");
	};
}

describe("review clientAction", () => {
	it.each([
		["save", SAVE],
		["discard", DISCARD],
	])("reports an unconfirmed %s when its request fails", async (_, fields) => {
		const result = await clientAction(args(fields, dropped()));
		expect(result).toEqual({ unconfirmed: true });
	});

	it("passes the server's answer through", async () => {
		const answer = { failed: true };
		const result = await clientAction(args(SAVE, async () => answer));
		expect(result).toBe(answer);
	});

	it("rethrows a redirect", async () => {
		const response = redirect("/to-review");
		await expect(
			clientAction(
				args(DISCARD, async () => {
					throw response;
				}),
			),
		).rejects.toBe(response);
	});

	it("rethrows a thrown data() response", async () => {
		const thrown = data({ failed: true }, { status: 400 });
		await expect(
			clientAction(
				args(SAVE, async () => {
					throw thrown;
				}),
			),
		).rejects.toBe(thrown);
	});

	it("rethrows when the request was aborted by a navigation away", async () => {
		const error = new DOMException("Aborted", "AbortError");
		await expect(
			clientAction(
				args(
					SAVE,
					async () => {
						throw error;
					},
					{ aborted: true },
				),
			),
		).rejects.toBe(error);
	});
});
