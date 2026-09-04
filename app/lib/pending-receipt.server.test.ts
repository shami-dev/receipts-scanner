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

/**
 * These run against a real (temporary, local) libSQL database rather than a
 * fake, because the thing under test is precisely that the handoff survives
 * outside the process: an in-memory double would pass no matter what.
 */

const { deleteReceiptFile } = vi.hoisted(() => ({
	deleteReceiptFile: vi.fn(async (_publicId: string) => {}),
}));

vi.mock("~/lib/cloudinary.server", () => ({
	deleteReceiptFile,
	// The module under test calls the shared best-effort wrapper, not
	// `deleteReceiptFile` directly — mirror its real "call it, swallow any
	// failure" body so the mock stays a faithful stand-in.
	deleteReceiptFileBestEffort: async (publicId: string) => {
		try {
			await deleteReceiptFile(publicId);
		} catch {
			// Intentionally ignored, same as the real implementation.
		}
	},
}));

const directory = mkdtempSync(join(tmpdir(), "pending-receipts-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Set before anything imports db/config.ts, which resolves the target once at
// module scope. dotenv does not overwrite variables that are already set, so
// this wins over a developer's .env.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type PendingReceiptModule = typeof import("~/lib/pending-receipt.server");
type DbModule = typeof import("../../db");

let pendingReceipts: PendingReceiptModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

const extracted: ExtractedReceipt = {
	store: { name: "REWE", address: "Hauptstr. 1" },
	receipt: {
		transactionDate: "2026-08-20",
		totalPaidCents: 1234,
		currency: "EUR",
		receiptKind: "grocery",
		pantryRelevant: true,
		items: [
			{
				rawName: "Milch 1L",
				category: "DAIRY",
				subcategory: "Milk",
				productType: "Milk",
				quantity: 2,
				unit: "pieces",
				unitPriceCents: 617,
				grossPriceCents: 1234,
				discountCents: 0,
				totalPriceCents: 1234,
				taxClass: "A",
				taxRatePercent: 7,
				pantryRelevant: true,
			},
		],
	},
};

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	pendingReceipts = await import("~/lib/pending-receipt.server");
	({ db, schema } = await import("../../db"));

	await db.insert(schema.user).values([
		{ id: USER_ID, email: "one@example.com" },
		{ id: OTHER_USER_ID, email: "two@example.com" },
	]);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
	deleteReceiptFile.mockClear();
	await db.delete(schema.pendingReceipts);
	await db.delete(schema.skippedUploads);
});

describe("pending receipts", () => {
	it("round-trips an extraction through the database", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});

		const entry = await pendingReceipts.getPendingReceipt(token, USER_ID);

		expect(entry).toMatchObject({
			id: token,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});
		expect(entry?.expiresAt.getTime()).toBeGreaterThan(Date.now());
	});

	it("carries the review preview URL, and defaults it to null", async () => {
		const withPreview = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: "receipts/user-1/withpreview.jpg",
			contentType: "image/jpeg",
			previewUrl: "https://res.cloudinary.com/demo/image/upload/w_1200/a.jpg",
			extracted,
		});
		const withoutPreview = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/nopreview.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await expect(
			pendingReceipts.getPendingReceipt(withPreview, USER_ID),
		).resolves.toMatchObject({
			previewUrl: "https://res.cloudinary.com/demo/image/upload/w_1200/a.jpg",
		});
		// A Cloudinary transform that failed must not cost the user their
		// extraction — the review still opens, just without a picture.
		await expect(
			pendingReceipts.getPendingReceipt(withoutPreview, USER_ID),
		).resolves.toMatchObject({ previewUrl: null });
	});

	it("carries the perceptual hash, and defaults it to null", async () => {
		const withHash = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: "receipts/user-1/withphash.jpg",
			contentType: "image/jpeg",
			perceptualHash: "d09d0f6b3a1c8e42",
			extracted,
		});
		const withoutHash = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/nophash.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await expect(
			pendingReceipts.getPendingReceipt(withHash, USER_ID),
		).resolves.toMatchObject({ perceptualHash: "d09d0f6b3a1c8e42" });
		await expect(
			pendingReceipts.getPendingReceipt(withoutHash, USER_ID),
		).resolves.toMatchObject({ perceptualHash: null });
	});

	it("does not hand a pending receipt to another user", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await expect(
			pendingReceipts.getPendingReceipt(token, OTHER_USER_ID),
		).resolves.toBeUndefined();
	});

	it("finds a live review by the public id of its stored PDF", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await expect(
			pendingReceipts.findPendingReceiptByPublicId(
				USER_ID,
				"receipts/user-1/abc.pdf",
			),
		).resolves.toMatchObject({ id: token });

		await expect(
			pendingReceipts.findPendingReceiptByPublicId(
				OTHER_USER_ID,
				"receipts/user-1/abc.pdf",
			),
		).resolves.toBeUndefined();
	});

	it("expires a review and releases the PDF it was holding", async () => {
		await db.insert(schema.pendingReceipts).values({
			id: "expired-token",
			userId: USER_ID,
			filename: "old.pdf",
			cloudinaryPublicId: "receipts/user-1/old.pdf",
			contentType: "application/pdf",
			extracted,
			createdAt: new Date(Date.now() - 2 * pendingReceipts.PENDING_TTL_MS),
			expiresAt: new Date(Date.now() - pendingReceipts.PENDING_TTL_MS),
		});

		await expect(
			pendingReceipts.getPendingReceipt("expired-token", USER_ID),
		).resolves.toBeUndefined();

		expect(deleteReceiptFile).toHaveBeenCalledWith("receipts/user-1/old.pdf");
		await expect(db.select().from(schema.pendingReceipts)).resolves.toEqual([]);
	});

	it("also releases a skipped-upload record still naming an expired row's blob", async () => {
		await db.insert(schema.pendingReceipts).values({
			id: "expired-token-2",
			userId: USER_ID,
			filename: "old.pdf",
			cloudinaryPublicId: "receipts/user-1/old2.pdf",
			contentType: "application/pdf",
			extracted,
			createdAt: new Date(Date.now() - 2 * pendingReceipts.PENDING_TTL_MS),
			expiresAt: new Date(Date.now() - pendingReceipts.PENDING_TTL_MS),
		});
		await db.insert(schema.skippedUploads).values({
			id: "stale-skip-2",
			userId: USER_ID,
			cloudinaryPublicId: "receipts/user-1/old2.pdf",
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
		});

		await pendingReceipts.getPendingReceipt("expired-token-2", USER_ID);

		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});

	it("keeps the stored PDF when a review ends in a saved receipt", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await pendingReceipts.deletePendingReceipt(token, USER_ID);

		expect(deleteReceiptFile).not.toHaveBeenCalled();
		await expect(
			pendingReceipts.getPendingReceipt(token, USER_ID),
		).resolves.toBeUndefined();
	});

	it("takes the stored file with it when a review is discarded", async () => {
		// The opposite of the case above: nothing will ever reference this blob
		// again, and leaving it would reserve that file's content hash as a
		// false duplicate for the rest of the TTL.
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "burger-king.jpg",
			cloudinaryPublicId: "receipts/user-1/bk.jpg",
			contentType: "image/jpeg",
			extracted,
		});

		await pendingReceipts.discardPendingReceipt(token, USER_ID);

		expect(deleteReceiptFile).toHaveBeenCalledWith("receipts/user-1/bk.jpg");
		await expect(
			pendingReceipts.getPendingReceipt(token, USER_ID),
		).resolves.toBeUndefined();
	});

	// A file can reach a pending row after first being recorded as a skipped
	// near-duplicate ("Scan anyway") — `ingestReceiptFile` clears that record on
	// a successful ingest, but that clear is itself best-effort, so a stale row
	// can still be sitting there by the time this same blob is discarded. Found
	// live: a real account had exactly this — a `skipped_uploads` row still
	// naming a blob that discard had already deleted.
	it("also releases a skipped-upload record still naming the discarded blob", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "burger-king.jpg",
			cloudinaryPublicId: "receipts/user-1/bk.jpg",
			contentType: "image/jpeg",
			extracted,
		});
		await db.insert(schema.skippedUploads).values({
			id: "stale-skip",
			userId: USER_ID,
			cloudinaryPublicId: "receipts/user-1/bk.jpg",
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
		});

		await pendingReceipts.discardPendingReceipt(token, USER_ID);

		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});

	it("will not let one user discard another's review or file", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await pendingReceipts.discardPendingReceipt(token, OTHER_USER_ID);

		expect(deleteReceiptFile).not.toHaveBeenCalled();
		await expect(
			pendingReceipts.getPendingReceipt(token, USER_ID),
		).resolves.toBeDefined();
	});

	it("leaves another user's review alone when deleting by token", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await pendingReceipts.deletePendingReceipt(token, OTHER_USER_ID);

		await expect(
			pendingReceipts.getPendingReceipt(token, USER_ID),
		).resolves.toBeDefined();
	});
});

/**
 * The queue a batch upload leaves behind. Five files become five independent
 * rows, and until this existed nothing could reach the second one — a review
 * was only ever addressable by the token its own upload redirected to.
 */
describe("listPendingReceipts", () => {
	async function seed(
		userId: string,
		filename: string,
		createdAt: Date,
	): Promise<string> {
		const id = `token-${filename}-${createdAt.getTime()}`;
		await db.insert(schema.pendingReceipts).values({
			id,
			userId,
			filename,
			cloudinaryPublicId: `receipts/${userId}/${filename}`,
			contentType: "image/jpeg",
			extracted,
			createdAt,
			expiresAt: new Date(createdAt.getTime() + pendingReceipts.PENDING_TTL_MS),
		});
		return id;
	}

	it("returns the open reviews oldest first", async () => {
		const base = Date.now();
		// Inserted out of order, so passing cannot be an accident of insertion.
		const second = await seed(USER_ID, "b.jpg", new Date(base + 1000));
		const third = await seed(USER_ID, "c.jpg", new Date(base + 2000));
		const first = await seed(USER_ID, "a.jpg", new Date(base));

		const entries = await pendingReceipts.listPendingReceipts(USER_ID);

		expect(entries.map((entry) => entry.id)).toEqual([first, second, third]);
		expect(entries.map((entry) => entry.filename)).toEqual([
			"a.jpg",
			"b.jpg",
			"c.jpg",
		]);
	});

	it("lists only this user's reviews", async () => {
		const mine = await seed(USER_ID, "mine.jpg", new Date());
		await seed(OTHER_USER_ID, "theirs.jpg", new Date());

		await expect(
			pendingReceipts.listPendingReceipts(USER_ID),
		).resolves.toMatchObject([{ id: mine }]);
	});

	it("leaves out a review that has expired", async () => {
		const live = await seed(USER_ID, "live.jpg", new Date());
		await db.insert(schema.pendingReceipts).values({
			id: "stale",
			userId: USER_ID,
			filename: "stale.jpg",
			cloudinaryPublicId: "receipts/user-1/stale.jpg",
			contentType: "image/jpeg",
			extracted,
			createdAt: new Date(Date.now() - 2 * pendingReceipts.PENDING_TTL_MS),
			expiresAt: new Date(Date.now() - pendingReceipts.PENDING_TTL_MS),
		});

		await expect(
			pendingReceipts.listPendingReceipts(USER_ID),
		).resolves.toMatchObject([{ id: live }]);

		// Listing runs the same lazy sweep every other read does, so the stale
		// row's Cloudinary blob is reclaimed rather than merely hidden.
		expect(deleteReceiptFile).toHaveBeenCalledWith("receipts/user-1/stale.jpg");
	});

	it("is empty when nothing is open", async () => {
		await expect(pendingReceipts.listPendingReceipts(USER_ID)).resolves.toEqual(
			[],
		);
	});
});
