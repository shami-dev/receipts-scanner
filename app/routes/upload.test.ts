import { data, redirect } from "react-router";
import { describe, expect, it, vi } from "vitest";

/**
 * `clientAction` turns a scan whose answer never arrived (iOS Safari drops the
 * request when the user switches apps; the server finishes it anyway) into a
 * "result unknown" notice, and leaves every answer the server did give alone.
 * Server modules are stubbed: only the client wrapper is under test.
 */

vi.mock("~/lib/rate-limit.server", () => ({}));
vi.mock("~/lib/receipt-ingest.server", () => ({}));
vi.mock("~/lib/upload-batch.server", () => ({}));

const { clientAction } = await import("./upload");

type ClientActionArgs = Parameters<typeof clientAction>[0];

function args(
	intent: string,
	serverAction: () => Promise<unknown>,
	init: { aborted?: boolean } = {},
): ClientActionArgs {
	const controller = new AbortController();
	if (init.aborted) controller.abort();
	const request = new Request("http://localhost/upload", {
		method: "POST",
		body: new URLSearchParams({ intent }),
		signal: controller.signal,
	});
	// Only `request` and `serverAction` are read; the rest of the args object
	// is router plumbing this wrapper never touches.
	return {
		request,
		serverAction,
	} as Partial<ClientActionArgs> as ClientActionArgs;
}

describe("upload clientAction", () => {
	it("reports an unknown result when the scan's request fails", async () => {
		const result = await clientAction(
			args("scan", async () => {
				throw new TypeError("Load failed");
			}),
		);
		expect(result).toEqual({ scanResultUnknown: true });
	});

	it("passes the server's answer through", async () => {
		const answer = { scannedCount: 2 };
		const result = await clientAction(args("scan", async () => answer));
		expect(result).toBe(answer);
	});

	it("rethrows a redirect", async () => {
		const response = redirect("/to-review/receipt?token=t");
		await expect(
			clientAction(
				args("scan", async () => {
					throw response;
				}),
			),
		).rejects.toBe(response);
	});

	it("rethrows a thrown data() response", async () => {
		const thrown = data({ error: "no" }, { status: 400 });
		await expect(
			clientAction(
				args("scan", async () => {
					throw thrown;
				}),
			),
		).rejects.toBe(thrown);
	});

	it("leaves other intents' failures to the error boundary", async () => {
		const error = new TypeError("Load failed");
		await expect(
			clientAction(
				args("dismiss-last-batch", async () => {
					throw error;
				}),
			),
		).rejects.toBe(error);
	});

	it("rethrows when the request was aborted by a navigation away", async () => {
		const error = new DOMException("Aborted", "AbortError");
		await expect(
			clientAction(
				args(
					"scan",
					async () => {
						throw error;
					},
					{ aborted: true },
				),
			),
		).rejects.toBe(error);
	});
});
