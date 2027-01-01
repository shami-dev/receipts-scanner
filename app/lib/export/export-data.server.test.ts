import { afterEach, describe, expect, it, vi } from "vitest";
import { bought } from "~/lib/prices/fixtures";

const { getInsightReceiptsForUser, countPendingReceipts } = vi.hoisted(() => ({
	getInsightReceiptsForUser: vi.fn(),
	countPendingReceipts: vi.fn(async () => 4),
}));
vi.mock("~/lib/receipts.server", () => ({ getInsightReceiptsForUser }));
vi.mock("~/lib/pending-receipt.server", () => ({ countPendingReceipts }));

import { getExportForUser } from "./export-data.server";

const NOW = new Date("2027-01-01T10:00:00Z");

afterEach(() => vi.clearAllMocks());

describe("getExportForUser", () => {
	it("has one person's receipts, with names instead of ids", async () => {
		getInsightReceiptsForUser.mockResolvedValueOnce([
			bought("2026-12-28", "Lantern", {
				product: "Butter",
				printed: "BUTTER 250G",
				cents: 249,
				quantity: 2,
				discountCents: 50,
			}),
		]);
		const data = await getExportForUser("sam", NOW);
		expect(getInsightReceiptsForUser).toHaveBeenCalledWith("sam");
		expect(countPendingReceipts).toHaveBeenCalledWith("sam");
		expect(data).toMatchObject({
			thisMonth: "2027-01",
			waiting: 4,
			copies: [],
		});
		expect(data.receipts).toEqual([
			{
				date: "2026-12-28",
				store: "Lantern",
				address: null,
				currency: "EUR",
				paidCents: 249,
				depositCents: 0,
				items: [
					{
						name: "Butter",
						printed: "BUTTER 250G",
						category: expect.stringMatching(/./),
						subcategory: expect.stringMatching(/./),
						packs: 2,
						amount: { unit: "g", value: 500 },
						paidCents: 249,
						fullCents: 299,
					},
				],
			},
		]);
	});

	it("has a receipt that was saved twice once, and says in which month", async () => {
		const once = bought("2026-12-28", "Lantern", {
			product: "Butter",
			printed: "BUTTER",
			cents: 249,
		});
		getInsightReceiptsForUser.mockResolvedValueOnce([
			once,
			{ ...once, id: "again" },
		]);
		const data = await getExportForUser("sam", NOW);
		expect(data.receipts).toHaveLength(1);
		expect(data.copies).toEqual(["2026-12"]);
	});
});
