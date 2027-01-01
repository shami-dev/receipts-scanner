import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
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
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";

/** Against a real (temporary, local) database: what Undo has to put back is rows. */

const { deleteReceiptFile } = vi.hoisted(() => ({
	deleteReceiptFile: vi.fn(async (_publicId: string) => undefined),
}));
vi.mock("~/lib/cloudinary.server", () => ({ deleteReceiptFile }));

const directory = mkdtempSync(join(tmpdir(), "receipt-removal-"));
const databaseUrl = `file:${join(directory, "test.db")}`;
// Set before anything imports db/config.ts, which resolves the target once.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

let removal: typeof import("~/lib/receipt-removal.server");
let pendingReceipts: typeof import("~/lib/pending-receipt.server");
let outcome: typeof import("~/lib/review-outcome.server");
let db: typeof import("../../db")["db"];
let schema: typeof import("../../db")["schema"];

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

const item = (rawName: string, cents: number): ExtractedReceiptItem => ({
	rawName,
	category: "DAIRY",
	subcategory: "Yogurt",
	productType: "Kefir",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: cents,
	grossPriceCents: cents,
	discountCents: 0,
	totalPriceCents: cents,
	taxClass: "B",
	taxRatePercent: 6,
	pantryRelevant: true,
});
const extracted: ExtractedReceipt = {
	store: { name: "Larkmoor Market", address: "1 Example Street" },
	receipt: {
		transactionDate: "2026-12-20",
		totalPaidCents: 600,
		currency: "EUR",
		items: [item("ZEBRA", 300), item("APPLE", 100), item("MANGO", 200)],
	},
};

/** A receipt of `USER_ID`'s, saved from a review of the photo `name`. */
async function saved(name = "a.jpg") {
	const token = await pendingReceipts.setPendingReceipt({
		userId: USER_ID,
		filename: name,
		cloudinaryPublicId: `receipts/${name}`,
		contentType: "image/jpeg",
		extracted,
	});
	const entry = await pendingReceipts.getPendingReceipt(token, USER_ID);
	if (!entry) throw new Error("Couldn't find the review just added");
	await outcome.saveReview(entry, USER_ID, extracted, null);
	const [receipt] = await db
		.select({ id: schema.receipts.id })
		.from(schema.receipts)
		.where(eq(schema.receipts.sourcePublicId, `receipts/${name}`));
	return { id: receipt.id, token };
}

const rowsOf = async () => ({
	receipts: await db.select().from(schema.receipts),
	items: await db.select().from(schema.receiptItems).orderBy(sql`rowid`),
	extractions: await db.select().from(schema.receiptExtractions),
});
const keptRows = () => db.select().from(schema.pendingReceipts);
/** As if the minute were over. */
const purge = () =>
	pendingReceipts.purgeEndedReceipts(
		USER_ID,
		Date.now() + pendingReceipts.UNDO_MS + 5000,
	);

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	removal = await import("~/lib/receipt-removal.server");
	pendingReceipts = await import("~/lib/pending-receipt.server");
	outcome = await import("~/lib/review-outcome.server");
	({ db, schema } = await import("../../db"));
	await db.insert(schema.user).values([
		{ id: USER_ID, email: "one@example.com" },
		{ id: OTHER_USER_ID, email: "two@example.com" },
	]);
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

beforeEach(async () => {
	deleteReceiptFile.mockClear();
	await db.delete(schema.receiptExtractions);
	await db.delete(schema.receiptItems);
	await db.delete(schema.receipts);
	await db.delete(schema.pendingReceipts);
});

describe("deleteReceipt", () => {
	it("takes the receipt out at once, and its photo after the minute", async () => {
		const { id } = await saved();
		expect(await removal.deleteReceipt(USER_ID, id)).toBe(true);
		expect(await rowsOf()).toEqual({
			receipts: [],
			items: [],
			extractions: [],
		});
		await pendingReceipts.purgeEndedReceipts(USER_ID);
		expect(deleteReceiptFile).not.toHaveBeenCalled();

		await purge();
		expect(deleteReceiptFile).toHaveBeenCalledExactlyOnceWith("receipts/a.jpg");
		expect(await keptRows()).toEqual([]);
	});

	it("never shows up in To review", async () => {
		const { id } = await saved();
		await removal.deleteReceipt(USER_ID, id);
		expect(await pendingReceipts.listPendingReceiptIds(USER_ID)).toEqual([]);
		expect(await pendingReceipts.countPendingReceipts(USER_ID)).toBe(0);
		expect(await pendingReceipts.getPendingReceipt(id, USER_ID)).toBeFalsy();
		// Not even to who asks for it as a review.
		expect(await outcome.undoReviews([id], USER_ID)).toEqual([]);
	});

	it("touches nobody else's, and nothing that is gone", async () => {
		const { id } = await saved();
		const before = await rowsOf();
		expect(await removal.deleteReceipt(OTHER_USER_ID, id)).toBe(false);
		expect(await rowsOf()).toEqual(before);
		expect(await removal.deleteReceipt(USER_ID, "gone")).toBe(false);
		await removal.deleteReceipt(USER_ID, id);
		expect(await removal.deleteReceipt(USER_ID, id)).toBe(false);
	});
});

describe("undoDeletion", () => {
	it("puts everything back as it was, in the same order", async () => {
		const { id } = await saved();
		await db.insert(schema.receiptExtractions).values({
			id: "extraction",
			userId: USER_ID,
			receiptId: id,
			source: "upload",
			extractionModel: "made-up",
			extractionReasoningEffort: "none",
			extractionPromptHash: "a",
			classificationModel: "made-up",
			classificationPromptHash: "b",
			extractionOutput: { items: [] },
			classificationOutput: { items: [] },
		});
		const before = await rowsOf();
		expect(before.items).toHaveLength(3);
		expect(before.extractions.length).toBeGreaterThan(0);

		await removal.deleteReceipt(USER_ID, id);
		expect(await removal.undoDeletion(USER_ID, id)).toBe(true);
		expect(await rowsOf()).toEqual(before);
		// The photo is the receipt's again, whenever the minute is over.
		await purge();
		expect(deleteReceiptFile).not.toHaveBeenCalled();
	});

	it("gives the same answer when asked twice", async () => {
		const { id } = await saved();
		await removal.deleteReceipt(USER_ID, id);
		const undo = () => removal.undoDeletion(USER_ID, id);
		expect([await undo(), await undo()]).toEqual([true, true]);
		expect((await rowsOf()).receipts).toHaveLength(1);
	});

	it("is too late once the photo is gone", async () => {
		const { id } = await saved();
		await removal.deleteReceipt(USER_ID, id);
		await purge();
		expect(await removal.undoDeletion(USER_ID, id)).toBe(false);
		expect((await rowsOf()).receipts).toEqual([]);
	});

	it("brings back nobody else's", async () => {
		const { id } = await saved();
		await removal.deleteReceipt(USER_ID, id);
		expect(await removal.undoDeletion(OTHER_USER_ID, id)).toBe(false);
		expect(await removal.undoDeletion(USER_ID, id)).toBe(true);
	});

	it("works for a receipt saved without a photo", async () => {
		const { id } = await saved();
		const photo = { sourcePublicId: null, sourceContentType: null };
		await db.update(schema.receipts).set(photo);
		const before = await rowsOf();
		await removal.deleteReceipt(USER_ID, id);
		expect(await removal.undoDeletion(USER_ID, id)).toBe(true);
		expect(await rowsOf()).toEqual(before);

		await removal.deleteReceipt(USER_ID, id);
		await purge();
		expect(await keptRows()).toEqual([]);
		expect(deleteReceiptFile).not.toHaveBeenCalled();
	});

	it("gives way to a new scan of the same photo", async () => {
		const { id } = await saved();
		await removal.deleteReceipt(USER_ID, id);
		await pendingReceipts.forgetEndedReceipt(USER_ID, "receipts/a.jpg");
		await purge();
		expect(deleteReceiptFile).not.toHaveBeenCalled();
		expect(await removal.undoDeletion(USER_ID, id)).toBe(false);
	});
});
