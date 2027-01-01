import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import type { ExtractedReceipt } from "~/lib/openai.server";

/**
 * Loading the demo and keeping its dates current, against a real (temporary,
 * local) database that already holds another account's data.
 */

const directory = mkdtempSync(join(tmpdir(), "demo-data-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

const { env } = process;
// Before anything imports db/config.ts, which resolves the target once.
env.DB_FILE_NAME = databaseUrl;
env.DB_URL = "";
env.USE_REMOTE_DB = "";

/** `DEMO_USER.id`, whose module opens the database when imported. */
const DEMO_ID = "demo";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-24T12:00:00Z");
const LATER = new Date(NOW.getTime() + 3 * WEEK_MS);

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

async function readTables(): Promise<Tables> {
	const client = createClient({ url: databaseUrl });
	const { rows: names } = await client.execute(
		"select name from sqlite_master where type = 'table' order by name",
	);
	const tables: Tables = {};
	for (const { name } of names) {
		const { rows } = await client.execute(`select * from "${name}"`);
		tables[String(name)] = rows.map((row) => ({ ...row }));
	}
	client.close();
	return tables;
}

/** A module's own copy, so its "already checked this week" starts out empty. */
async function newProcess() {
	vi.resetModules();
	return import("~/lib/demo-data.server");
}

/**
 * Another account's receipt with a product and a store the samples also use,
 * under its own classification for one and its own spelling for the other.
 */
const OTHER: ExtractedReceipt = {
	store: { name: "LARKMOOR MARKET", address: "12 Sample Street" },
	receipt: {
		transactionDate: "2026-12-01T10:00:00",
		totalPaidCents: 300,
		currency: "EUR",
		items: [
			["WHOLE MILK 1L", "Whole Milk", "DAIRY", "Milk & Cream"] as const,
			["BANANAS", "Banana chips", "SNACKS", "Nuts & Dried Fruit"] as const,
			["FROZEN PEAS", "Peas", "FROZEN", "Frozen Fruit & Vegetables"] as const,
		].map(([rawName, productType, category, subcategory]) => ({
			rawName,
			productType,
			category,
			subcategory,
			quantity: 1,
			unit: "pieces" as const,
			unitPriceCents: 100,
			grossPriceCents: 100,
			discountCents: 0,
			totalPriceCents: 100,
			taxClass: "A",
			taxRatePercent: 6,
			pantryRelevant: true,
		})),
	},
};

let before: Tables;

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	const { db, schema } = await import("../../db");
	const { persistExtractedReceipts } = await import("~/lib/receipts.server");
	const { setPendingReceipt } = await import("~/lib/pending-receipt.server");
	await db
		.insert(schema.user)
		.values({ id: "other", email: "other@example.test" });
	const file = { filename: "a.jpg", contentType: "image/jpeg" };
	await persistExtractedReceipts(
		[{ data: OTHER, source: { ...file, publicId: "receipts/other/a" } }],
		"other",
	);
	await setPendingReceipt({
		...file,
		userId: "other",
		cloudinaryPublicId: "receipts/other/b",
		extracted: OTHER,
	});
	before = await readTables();
});

beforeEach(async () => {
	await (await newProcess()).seedDemo(NOW);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

describe("loading the demo", () => {
	it("teaches no product aliases", async () => {
		const after = await readTables();
		expect(before.product_aliases.length).toBeGreaterThan(0);
		expect(after.product_aliases).toEqual(before.product_aliases);
	});

	it("leaves how another account's scans are classified alone", async () => {
		const { withLearnedClassifications } = await import(
			"~/lib/receipts.server"
		);
		const scan = structuredClone(OTHER);
		scan.receipt.items[1].productType = "Something else";
		const [item] = (
			await withLearnedClassifications(scan, "other")
		).receipt.items.slice(1);
		expect(item).toMatchObject({
			productType: "Banana chips",
			category: "SNACKS",
		});
	});

	it("adds rows only, and changes none that were there", async () => {
		const after = await readTables();
		for (const [table, rows] of Object.entries(before)) {
			expect(after[table], table).toEqual(expect.arrayContaining(rows));
		}
		// Whatever it adds to a table with an owner belongs to the demo.
		for (const table of ["receipts", "pending_receipts"]) {
			const added = after[table].slice(before[table].length);
			expect(added.length).toBeGreaterThan(0);
			expect(added.every((row) => row.user_id === DEMO_ID)).toBe(true);
		}
	});

	it("reuses the shared store and product rows already there", async () => {
		const { stores, products, product_types: types } = await readTables();
		expect(stores.filter((s) => s.name === "LARKMOOR MARKET")).toHaveLength(1);
		expect(stores).toHaveLength(6);
		expect(products.filter((p) => p.raw_name === "WHOLE MILK 1L")).toHaveLength(
			1,
		);
		// One listed product, whoever saved it first and however they typed it.
		expect(types.filter((t) => t.id === "whole-milk")).toMatchObject([
			{ name: "Whole milk", user_id: null },
		]);
	});

	it("gives nobody a way in to the demo account", async () => {
		const after = await readTables();
		for (const table of ["account", "session", "inbound_addresses"]) {
			expect(after[table], table).toEqual([]);
		}
	});

	it("saves receipts whose items add up to their totals", async () => {
		const { receipts, receipt_items: items } = await readTables();
		const own = receipts.filter((r) => r.user_id === DEMO_ID);
		expect(own).toHaveLength(180);
		for (const receipt of own) {
			const total = items
				.filter((item) => item.receipt_id === receipt.id)
				.reduce((sum, item) => sum + Number(item.total_price_cents), 0);
			expect(total).toBe(receipt.total_paid_cents);
		}
	});

	it("ends up the same when run again", async () => {
		const first = await readTables();
		await (await newProcess()).seedDemo(NOW);
		const second = await readTables();
		for (const table of Object.keys(first)) {
			// Saved items get new ids each time; nothing refers to them.
			const comparable = (rows: Row[]) =>
				rows
					.map(({ id, updated_at, ...row }) =>
						table === "receipt_items" ? row : { id, ...row },
					)
					.map((row) => JSON.stringify(row))
					.sort();
			expect(comparable(second[table]), table).toEqual(
				comparable(first[table]),
			);
		}
	});

	it("gives each review the page's own warnings", async () => {
		const { listPendingReceipts } = await import(
			"~/lib/pending-receipt.server"
		);
		const { openReviews, openingDraft, reviewFacts } = await import(
			"~/lib/review-opening.server"
		);
		const { reviewTickets } = await import("~/lib/to-review-rows");
		const { findPossibleDuplicateReceipt } = await import(
			"~/lib/receipts.server"
		);
		const entries = await listPendingReceipts(DEMO_ID);
		const tickets = reviewTickets(
			(await openReviews(entries, DEMO_ID)).map(({ entry, review }) => ({
				entry,
				draft: openingDraft(review),
				facts: reviewFacts(review),
			})),
		);
		expect(tickets.map(({ status }) => status.label)).toEqual([
			"2 to check",
			"Totals match",
			"€5.00 missing",
			"1 to check",
			"Totals match",
		]);
		for (const { extracted, id } of entries) {
			const duplicate = await findPossibleDuplicateReceipt(DEMO_ID, {
				storeName: extracted.store.name,
				transactionDate: new Date(extracted.receipt.transactionDate),
				totalPaidCents: extracted.receipt.totalPaidCents,
				currency: "EUR",
			});
			expect(duplicate, id).toBeUndefined();
		}
	});
});

describe("keeping the dates current", () => {
	/** What loading the demo fresh on that day would store. */
	async function datesWhenLoaded(now: Date) {
		await (await newProcess()).seedDemo(now);
		return dates();
	}

	async function dates() {
		const { receipts, pending_receipts: pending } = await readTables();
		return {
			receipts: receipts.map((r) => [r.id, r.transaction_date]),
			pending: pending.map((p) => [
				p.id,
				p.created_at,
				p.extracted,
				p.preview_url,
			]),
		};
	}

	it("moves every date to where a fresh load would put it", async () => {
		const expected = await datesWhenLoaded(LATER);
		await (await newProcess()).seedDemo(NOW);
		expect(await dates()).not.toEqual(expected);

		await (await newProcess()).refreshDemoDates(LATER);
		expect(await dates()).toEqual(expected);
	});

	it("moves whole weeks, and nothing but the demo's dates", async () => {
		const old = await readTables();
		await (await newProcess()).refreshDemoDates(LATER);
		const moved = await readTables();
		for (const table of Object.keys(old)) {
			if (table === "receipts" || table === "pending_receipts") continue;
			expect(moved[table], table).toEqual(old[table]);
		}
		for (const [i, receipt] of moved.receipts.entries()) {
			const own = receipt.user_id === DEMO_ID;
			const { transaction_date: from, ...rest } = old.receipts[i];
			expect(receipt).toEqual({
				...rest,
				transaction_date: Number(from) + (own ? (3 * WEEK_MS) / 1000 : 0),
			});
		}
		const others = (tables: Tables) =>
			tables.pending_receipts.filter((row) => row.user_id === "other");
		expect(others(moved)).toEqual(others(old));
	});

	it("comes out right when visitors arrive together", async () => {
		const expected = await datesWhenLoaded(LATER);
		await (await newProcess()).seedDemo(NOW);
		const visitors = await Promise.all([newProcess(), newProcess()]);
		await Promise.all(
			visitors.flatMap(({ refreshDemoDates }) => [
				refreshDemoDates(LATER),
				refreshDemoDates(LATER),
			]),
		);
		expect(await dates()).toEqual(expected);
	});

	it("never moves back, and leaves dates from this week alone", async () => {
		const current = await dates();
		await (await newProcess()).refreshDemoDates(NOW);
		await (await newProcess()).refreshDemoDates(
			new Date(NOW.getTime() - 2 * WEEK_MS),
		);
		expect(await dates()).toEqual(current);
	});

	it("loads samples that a new version brings, and once for visitors together", async () => {
		const expected = await dates();
		const { receipts } = await readTables();
		const [gone] = receipts.filter((row) => row.user_id === DEMO_ID);
		const { db, schema } = await import("../../db");
		await db
			.delete(schema.receiptItems)
			.where(eq(schema.receiptItems.receiptId, String(gone.id)));
		await db
			.delete(schema.receipts)
			.where(eq(schema.receipts.id, String(gone.id)));
		const { refreshDemoDates } = await newProcess();
		await Promise.all([refreshDemoDates(NOW), refreshDemoDates(NOW)]);
		expect(await dates()).toEqual(expected);
	});

	it("asks the database once a week per process", async () => {
		const { refreshDemoDates } = await newProcess();
		const { db } = await import("../../db");
		const query = vi.spyOn(db.query.receipts, "findMany");
		await refreshDemoDates(NOW);
		await refreshDemoDates(NOW);
		expect(query).toHaveBeenCalledTimes(1);
		await refreshDemoDates(LATER);
		expect(query).toHaveBeenCalledTimes(2);
	});
});

describe("receipts to try things out on", () => {
	it("are someone's own, with the last of them saved twice", async () => {
		const { db, schema } = await import("../../db");
		const { addSampleReceipts } = await newProcess();
		await db
			.insert(schema.user)
			.values({ id: "sam", email: "sam@example.test" });
		const earlier = await readTables();
		await addSampleReceipts("sam", NOW);

		const { receipts, product_aliases: aliases } = await readTables();
		const own = receipts.filter((row) => row.user_id === "sam");
		expect(own).toHaveLength(81);
		const days = own.map((row) => Number(row.transaction_date));
		const last = own.filter(
			(row) => Number(row.transaction_date) === Math.max(...days),
		);
		expect(last).toHaveLength(2);
		expect(last[0].total_paid_cents).toBe(last[1].total_paid_cents);
		expect(aliases).toEqual(earlier.product_aliases);
	});
});
