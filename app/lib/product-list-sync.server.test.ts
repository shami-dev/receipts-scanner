import { describe, expect, it, vi } from "vitest";

// Reading the app's settings is what checks them, so importing this fails.
vi.mock("~/lib/env.server", () => {
	throw new Error("The app's settings were read.");
});

describe("syncProductList", () => {
	it("is there without the app's settings, as migrating has none", async () => {
		// `scripts/migrate.ts` imports it before `.env` is loaded. What it does is
		// tested in `saved-products.server.test.ts`.
		const sync = await import("~/lib/product-list-sync.server");
		expect(sync.syncProductList).toBeTypeOf("function");
	});
});
