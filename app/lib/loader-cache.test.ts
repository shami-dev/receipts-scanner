import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearLoaderCache,
	evictLoaderCache,
	servedFromLoaderCache,
	withLoaderCache,
} from "~/lib/loader-cache";

const request = (path: string) => new Request(`http://localhost${path}`);

type Page = { rows: number; toast: string | null };

beforeEach(() => {
	clearLoaderCache();
});

describe("withLoaderCache", () => {
	it("serves a second load of the same URL from the cache", async () => {
		const load = vi.fn(async (): Promise<Page> => ({ rows: 1, toast: null }));
		const first = await withLoaderCache(request("/receipts?range=all"), load);
		const second = await withLoaderCache(request("/receipts?range=all"), load);
		expect(load).toHaveBeenCalledTimes(1);
		expect(second).toBe(first);
	});

	it("keys by search as well as pathname", async () => {
		const load = vi.fn(async (): Promise<Page> => ({ rows: 1, toast: null }));
		await withLoaderCache(request("/receipts?pages=1"), load);
		await withLoaderCache(request("/receipts?pages=2"), load);
		expect(load).toHaveBeenCalledTimes(2);
	});

	it("reloads once an entry is older than a minute", async () => {
		let clock = 0;
		const now = () => clock;
		const load = vi.fn(async (): Promise<Page> => ({ rows: 1, toast: null }));
		await withLoaderCache(request("/prices"), load, { now });
		clock = 59_999;
		await withLoaderCache(request("/prices"), load, { now });
		expect(load).toHaveBeenCalledTimes(1);
		clock = 60_000;
		await withLoaderCache(request("/prices"), load, { now });
		expect(load).toHaveBeenCalledTimes(2);
	});

	it("returns the toast fresh but stores the forgotten copy", async () => {
		const forget = (page: Page) => ({ ...page, toast: null });
		const load = async (): Promise<Page> => ({
			rows: 1,
			toast: "Receipt deleted",
		});
		const fresh = await withLoaderCache(request("/receipts"), load, {
			forget,
		});
		const back = await withLoaderCache(request("/receipts"), load, { forget });
		expect(fresh.toast).toBe("Receipt deleted");
		expect(back.toast).toBeNull();
	});

	it("reloads after a clear", async () => {
		const load = vi.fn(async (): Promise<Page> => ({ rows: 1, toast: null }));
		await withLoaderCache(request("/dashboard"), load);
		clearLoaderCache();
		await withLoaderCache(request("/dashboard"), load);
		expect(load).toHaveBeenCalledTimes(2);
	});

	// Leaving the dashboard while its prices were still arriving cut them off,
	// and the next visits within the minute showed no Prices panel.
	it("reloads when something the page streams was cut off", async () => {
		let cutOff: (reason: Error) => void = () => undefined;
		const load = vi.fn(async () => ({
			rows: 1,
			panel: new Promise<string>((_, reject) => {
				cutOff = reject;
			}),
		}));
		await withLoaderCache(request("/dashboard"), load);
		await withLoaderCache(request("/dashboard"), load);
		expect(load).toHaveBeenCalledTimes(1);

		cutOff(new Error("aborted"));
		await Promise.resolve();
		await withLoaderCache(request("/dashboard"), load);
		expect(load).toHaveBeenCalledTimes(2);
	});

	it("doesn't store a load that was in flight when the cache was cleared", async () => {
		let finish: (page: Page) => void = () => undefined;
		const slow = () =>
			new Promise<Page>((resolve) => {
				finish = resolve;
			});
		const pending = withLoaderCache(request("/receipts"), slow);
		clearLoaderCache();
		finish({ rows: 1, toast: null });
		await pending;

		const load = vi.fn(async (): Promise<Page> => ({ rows: 2, toast: null }));
		const next = await withLoaderCache(request("/receipts"), load);
		expect(load).toHaveBeenCalledTimes(1);
		expect(next.rows).toBe(2);
	});

	it("drops the oldest entry past the cap", async () => {
		const load = vi.fn(async (): Promise<Page> => ({ rows: 1, toast: null }));
		for (let i = 0; i <= 30; i++) {
			await withLoaderCache(request(`/receipts?more=${i}`), load);
		}
		await withLoaderCache(request("/receipts?more=30"), load);
		expect(load).toHaveBeenCalledTimes(31);
		await withLoaderCache(request("/receipts?more=0"), load);
		expect(load).toHaveBeenCalledTimes(32);
	});
});

describe("evictLoaderCache", () => {
	it("drops only the matching entries", async () => {
		const load = vi.fn(async (): Promise<Page> => ({ rows: 1, toast: null }));
		await withLoaderCache(request("/dashboard"), load);
		await withLoaderCache(request("/dashboard?range=last-month"), load);
		evictLoaderCache((url) => !url.searchParams.has("range"));
		await withLoaderCache(request("/dashboard?range=last-month"), load);
		expect(load).toHaveBeenCalledTimes(2);
		await withLoaderCache(request("/dashboard"), load);
		expect(load).toHaveBeenCalledTimes(3);
	});
});

describe("servedFromLoaderCache", () => {
	const currentUrl = new URL("http://localhost/receipts/abc");
	const nextUrl = new URL("http://localhost/receipts?range=all");
	const load = async (): Promise<Page> => ({ rows: 1, toast: null });

	it("is true for a navigation to a fresh entry", async () => {
		await withLoaderCache(request("/receipts?range=all"), load, {
			now: () => 0,
		});
		expect(servedFromLoaderCache({ currentUrl, nextUrl }, 59_999)).toBe(true);
	});

	it("is false for an uncached, expired or different URL", async () => {
		expect(servedFromLoaderCache({ currentUrl, nextUrl }, 0)).toBe(false);
		await withLoaderCache(request("/receipts?range=all"), load, {
			now: () => 0,
		});
		expect(servedFromLoaderCache({ currentUrl, nextUrl }, 60_000)).toBe(false);
		expect(
			servedFromLoaderCache(
				{ currentUrl, nextUrl: new URL("http://localhost/receipts") },
				0,
			),
		).toBe(false);
	});

	it("is false for a submission's revalidation", async () => {
		await withLoaderCache(request("/receipts?range=all"), load, {
			now: () => 0,
		});
		expect(
			servedFromLoaderCache({ currentUrl, nextUrl, formMethod: "POST" }, 0),
		).toBe(false);
	});

	it("is false when the URL isn't changing (a revalidate() call)", async () => {
		await withLoaderCache(request("/receipts?range=all"), load, {
			now: () => 0,
		});
		expect(servedFromLoaderCache({ currentUrl: nextUrl, nextUrl }, 0)).toBe(
			false,
		);
	});
});
