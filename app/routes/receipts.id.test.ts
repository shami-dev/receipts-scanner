import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * A receipt deleted on another device sends its page back to the list. The copy
 * of the list kept in this tab still has it, and on a computer the list opens
 * its latest receipt by itself: kept, the two would go back and forth.
 */

vi.mock("../../db", () => ({ db: {}, schema: {} }));
vi.mock("~/lib/receipts.server", () => ({}));
vi.mock("~/lib/receipt-removal.server", () => ({}));
vi.mock("~/lib/demo.server", () => ({}));

const { clientLoader } = await import("./receipts.$id");
const { clearLoaderCache, withLoaderCache } = await import(
	"~/lib/loader-cache"
);

type Args = Parameters<typeof clientLoader>[0];
const args = (serverLoader: () => Promise<unknown>) =>
	({ serverLoader }) as Args;

const list = new Request("http://app.local/receipts");

afterEach(clearLoaderCache);

describe("opening a receipt", () => {
	it("forgets the kept list when it sends back to it", async () => {
		await withLoaderCache(list, async () => "old");
		const gone = new Response(null, { status: 302 });
		await expect(clientLoader(args(() => Promise.reject(gone)))).rejects.toBe(
			gone,
		);
		expect(await withLoaderCache(list, async () => "new")).toBe("new");
	});

	it("keeps it when the receipt is there", async () => {
		await withLoaderCache(list, async () => "old");
		await clientLoader(args(async () => ({})));
		expect(await withLoaderCache(list, async () => "new")).toBe("old");
	});
});
