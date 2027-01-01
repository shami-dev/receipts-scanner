import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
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
import { createReceiptDraft, updateStore } from "~/lib/receipt-draft";

/** Against a real (temporary, local) database: what Undo has to put back is rows. */

const { deleteReceiptFile } = vi.hoisted(() => ({
	deleteReceiptFile: vi.fn(async (_publicId: string) => undefined),
}));
vi.mock("~/lib/cloudinary.server", () => ({ deleteReceiptFile }));

const directory = mkdtempSync(join(tmpdir(), "review-outcome-"));
const databaseUrl = `file:${join(directory, "test.db")}`;
// Set before anything imports db/config.ts, which resolves the target once.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

let outcome: typeof import("~/lib/review-outcome.server");
let pendingReceipts: typeof import("~/lib/pending-receipt.server");
let receiptsServer: typeof import("~/lib/receipts.server");
let removal: typeof import("~/lib/receipt-removal.server");
let db: typeof import("../../db")["db"];
let schema: typeof import("../../db")["schema"];

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

const extracted: ExtractedReceipt = {
	store: { name: "Larkmoor Market", address: "1 Example Street" },
	receipt: {
		transactionDate: "2026-12-20",
		totalPaidCents: 179,
		currency: "EUR",
		items: [
			{
				rawName: "KEFIR 500ML",
				category: "DAIRY",
				subcategory: "Yogurt",
				productType: "Kefir",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 179,
				grossPriceCents: 179,
				discountCents: 0,
				totalPriceCents: 179,
				taxClass: "B",
				taxRatePercent: 6,
				pantryRelevant: true,
			},
		],
	},
};

async function waiting(name: string, userId = USER_ID, scan = extracted) {
	const token = await pendingReceipts.setPendingReceipt({
		userId,
		filename: name,
		cloudinaryPublicId: `receipts/${userId}/${name}`,
		contentType: "image/jpeg",
		extracted: scan,
	});
	const entry = await pendingReceipts.getPendingReceipt(token, userId);
	if (!entry) throw new Error("Couldn't find the receipt just added");
	return entry;
}

const listed = () => pendingReceipts.listPendingReceiptIds(USER_ID);
const rowsOf = async () => ({
	receipts: (await db.select().from(schema.receipts)).length,
	items: (await db.select().from(schema.receiptItems)).length,
});

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	outcome = await import("~/lib/review-outcome.server");
	pendingReceipts = await import("~/lib/pending-receipt.server");
	receiptsServer = await import("~/lib/receipts.server");
	removal = await import("~/lib/receipt-removal.server");
	({ db, schema } = await import("../../db"));
	await db.insert(schema.user).values([
		{ id: USER_ID, email: "one@example.com" },
		{ id: OTHER_USER_ID, email: "two@example.com" },
	]);
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

beforeEach(async () => {
	deleteReceiptFile.mockClear();
	await db.delete(schema.receiptItems);
	await db.delete(schema.receipts);
	await db.delete(schema.pendingReceipts);
});

describe("saveReview", () => {
	it("saves nothing once the review was ended in another tab", async () => {
		const discarded = await waiting("a.jpg");
		await outcome.discardReviews([discarded.id], USER_ID);
		expect(await outcome.saveReview(discarded, USER_ID, extracted, null)).toBe(
			false,
		);
		expect(await rowsOf()).toEqual({ receipts: 0, items: 0 });

		const saved = await waiting("b.jpg");
		const save = () => outcome.saveReview(saved, USER_ID, extracted, null);
		expect([await save(), await save()]).toEqual([true, false]);
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });
	});
});

describe("discardReviews", () => {
	it("names only the ones it discarded, which are what Undo brings back", async () => {
		const [saved, other] = [await waiting("a.jpg"), await waiting("b.jpg")];
		await outcome.saveReview(saved, USER_ID, extracted, null);
		expect(await outcome.discardReviews([saved.id, other.id], USER_ID)).toEqual(
			[other.id],
		);
	});
});

describe("saveReadyReviews", () => {
	/** `extracted` from another store, so no two of them look like copies. */
	const fromStore = (name: string, totalPaidCents = 179): ExtractedReceipt => ({
		store: { ...extracted.store, name },
		receipt: { ...extracted.receipt, totalPaidCents },
	});

	it("saves the ones with nothing to check, and leaves the rest waiting", async () => {
		const ready = await waiting("ready.jpg", USER_ID, fromStore("Quillmere"));
		const gap = await waiting("gap.jpg", USER_ID, fromStore("Pennywren", 500));
		const parked = await waiting("parked.jpg", USER_ID, fromStore("Corner"));
		await pendingReceipts.savePendingReceiptDraft(
			parked.id,
			USER_ID,
			createReceiptDraft(parked.extracted),
		);
		const notAsked = await waiting("other.jpg", USER_ID, fromStore("Fennel"));

		const asked = [ready.id, gap.id, parked.id];
		expect(await outcome.saveReadyReviews(asked, USER_ID)).toEqual([ready.id]);
		expect(new Set(await listed())).toEqual(
			new Set([gap.id, parked.id, notAsked.id]),
		);
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });

		// All of it can be undone at once.
		await outcome.undoReviews([ready.id], USER_ID);
		expect(await listed()).toHaveLength(4);
		expect(await rowsOf()).toEqual({ receipts: 0, items: 0 });
	});

	it("saves one of two photos of the same receipt", async () => {
		const [first, second] = [await waiting("a.jpg"), await waiting("b.jpg")];
		const saved = await outcome.saveReadyReviews(
			[first.id, second.id],
			USER_ID,
		);
		expect(saved).toHaveLength(1);
		expect(await listed()).toHaveLength(1);
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });
	});

	it("won't save another user's", async () => {
		const review = await waiting("a.jpg");
		expect(await outcome.saveReadyReviews([review.id], OTHER_USER_ID)).toEqual(
			[],
		);
		expect(await listed()).toEqual([review.id]);
	});
});

describe("undoReviews", () => {
	it("takes a saved receipt back to the review it came from", async () => {
		const review = await waiting("a.jpg");
		const draft = updateStore(createReceiptDraft(extracted), "name", "Corner");
		await outcome.saveReview(review, USER_ID, extracted, draft);
		expect(await listed()).toEqual([]);
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });

		expect(await outcome.undoReviews([review.id], USER_ID)).toEqual([
			review.id,
		]);
		expect(await rowsOf()).toEqual({ receipts: 0, items: 0 });
		expect(
			(await pendingReceipts.getPendingReceipt(review.id, USER_ID))?.draft,
		).toEqual(draft);
		expect(deleteReceiptFile).not.toHaveBeenCalled();

		// Pressed twice, or sent again after an answer that never arrived.
		expect(await outcome.undoReviews([review.id], USER_ID)).toEqual([
			review.id,
		]);

		// And saved once more.
		await outcome.saveReview(review, USER_ID, extracted, draft);
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });
	});

	it("brings back several at once, saved and discarded, and leaves the rest", async () => {
		const kept = await waiting("kept.jpg");
		const saved = await waiting("saved.jpg");
		const discarded = await waiting("discarded.jpg");
		for (const review of [kept, saved]) {
			await outcome.saveReview(review, USER_ID, extracted, null);
		}
		await outcome.discardReviews([discarded.id], USER_ID);

		const back = await outcome.undoReviews([saved.id, discarded.id], USER_ID);
		expect(new Set(back)).toEqual(new Set([saved.id, discarded.id]));
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });
	});

	it("doesn't bring back a receipt deleted since, or one gone for good", async () => {
		const saved = await waiting("saved.jpg");
		await outcome.saveReview(saved, USER_ID, extracted, null);
		const [{ id }] = await db.select().from(schema.receipts);
		await removal.deleteReceipt(USER_ID, id);
		expect(await outcome.undoReviews([saved.id], USER_ID)).toEqual([]);

		const discarded = await waiting("discarded.jpg");
		await outcome.discardReviews([discarded.id], USER_ID);
		await pendingReceipts.purgeEndedReceipts(
			USER_ID,
			Date.now() + pendingReceipts.UNDO_MS,
		);
		expect(await outcome.undoReviews([discarded.id], USER_ID)).toEqual([]);
	});

	it("keeps the receipt when its review goes for good in the meantime", async () => {
		const review = await waiting("a.jpg");
		await outcome.saveReview(review, USER_ID, extracted, null);
		// Between finding the review and bringing it back.
		const { listExistingReceiptIds } = receiptsServer;
		const lookup = vi
			.spyOn(receiptsServer, "listExistingReceiptIds")
			.mockImplementationOnce(async (...args) => {
				const ids = await listExistingReceiptIds(...args);
				await pendingReceipts.purgeEndedReceipts(
					USER_ID,
					Date.now() + pendingReceipts.UNDO_MS,
				);
				return ids;
			});
		expect(await outcome.undoReviews([review.id], USER_ID)).toEqual([]);
		expect(lookup).toHaveBeenCalled();
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });
	});

	it("won't touch another user's", async () => {
		const review = await waiting("a.jpg");
		await outcome.saveReview(review, USER_ID, extracted, null);
		expect(await outcome.undoReviews([review.id], OTHER_USER_ID)).toEqual([]);
		expect(await listed()).toEqual([]);
		expect(await rowsOf()).toEqual({ receipts: 1, items: 1 });
	});
});
