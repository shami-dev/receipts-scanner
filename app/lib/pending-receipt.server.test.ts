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

vi.mock("~/lib/cloudinary.server", () => ({ deleteReceiptFile }));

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

	it("discards the stored PDF when a review is explicitly started over", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/abc.pdf",
			contentType: "application/pdf",
			extracted,
		});

		await pendingReceipts.discardPendingReceipt(token, USER_ID);

		expect(deleteReceiptFile).toHaveBeenCalledWith("receipts/user-1/abc.pdf");
		await expect(
			pendingReceipts.getPendingReceipt(token, USER_ID),
		).resolves.toBeUndefined();
	});

	it("does not discard another user's review", async () => {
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
