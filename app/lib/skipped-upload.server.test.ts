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

/**
 * Same rationale as `pending-receipt.server.test.ts`: a real (temporary,
 * local) libSQL database, because the thing under test is exactly that a
 * skipped file's blob outlives the request that skipped it.
 */

const { deleteReceiptFile } = vi.hoisted(() => ({
	deleteReceiptFile: vi.fn(async (_publicId: string) => {}),
}));

vi.mock("~/lib/cloudinary.server", () => ({
	deleteReceiptFile,
	// The module under test — and, transitively, `pending-receipt.server.ts`'s
	// own cleanup — calls the shared best-effort wrapper, not
	// `deleteReceiptFile` directly. Mirror its real "call it, swallow any
	// failure" body so the mock stays a faithful stand-in.
	deleteReceiptFileBestEffort: async (publicId: string) => {
		try {
			await deleteReceiptFile(publicId);
		} catch {
			// Intentionally ignored, same as the real implementation.
		}
	},
}));

const directory = mkdtempSync(join(tmpdir(), "skipped-uploads-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type SkippedUploadModule = typeof import("~/lib/skipped-upload.server");
type DbModule = typeof import("../../db");

let skippedUpload: SkippedUploadModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	skippedUpload = await import("~/lib/skipped-upload.server");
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
	await db.delete(schema.skippedUploads);
	await db.delete(schema.pendingReceipts);
});

describe("recordSkippedUpload", () => {
	it("tracks a skipped file's blob", async () => {
		await skippedUpload.recordSkippedUpload(USER_ID, "receipts/user-1/a.jpg");

		const rows = await db.select().from(schema.skippedUploads);
		expect(rows).toMatchObject([
			{ userId: USER_ID, cloudinaryPublicId: "receipts/user-1/a.jpg" },
		]);
		expect(rows[0]?.expiresAt.getTime()).toBeGreaterThan(Date.now());
	});

	it("keeps two users' tracking of the same public id apart", async () => {
		// Not reachable in practice — `cloudinaryPublicId` already embeds the
		// owning user (`receipts/{userId}/...`) — but every other function here
		// is scoped by `userId` explicitly, and this one should read the same.
		await skippedUpload.recordSkippedUpload(USER_ID, "receipts/shared/a.jpg");
		await skippedUpload.recordSkippedUpload(
			OTHER_USER_ID,
			"receipts/shared/a.jpg",
		);

		const rows = await db.select().from(schema.skippedUploads);
		expect(rows.map((row) => row.userId).sort()).toEqual(
			[USER_ID, OTHER_USER_ID].sort(),
		);
	});

	it("renews the TTL instead of duplicating the row on a repeat skip", async () => {
		await skippedUpload.recordSkippedUpload(USER_ID, "receipts/user-1/a.jpg");
		const stale = new Date(Date.now() - 1000);
		await db
			.update(schema.skippedUploads)
			.set({ expiresAt: stale })
			.where(eq(schema.skippedUploads.userId, USER_ID));

		await skippedUpload.recordSkippedUpload(USER_ID, "receipts/user-1/a.jpg");

		const rows = await db.select().from(schema.skippedUploads);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.expiresAt.getTime()).toBeGreaterThan(stale.getTime());
	});
});

describe("clearSkippedUpload", () => {
	it("removes a tracked row", async () => {
		await skippedUpload.recordSkippedUpload(USER_ID, "receipts/user-1/a.jpg");

		await skippedUpload.clearSkippedUpload(USER_ID, "receipts/user-1/a.jpg");

		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});

	it("is a no-op when the file was never tracked", async () => {
		await expect(
			skippedUpload.clearSkippedUpload(USER_ID, "receipts/user-1/missing.jpg"),
		).resolves.toBeUndefined();
	});

	it("does not clear another user's tracked file", async () => {
		await skippedUpload.recordSkippedUpload(USER_ID, "receipts/user-1/a.jpg");

		await skippedUpload.clearSkippedUpload(
			OTHER_USER_ID,
			"receipts/user-1/a.jpg",
		);

		await expect(db.select().from(schema.skippedUploads)).resolves.toHaveLength(
			1,
		);
	});
});

describe("sweepExpiredSkippedUploads", () => {
	it("deletes an expired row and reclaims its blob", async () => {
		await db.insert(schema.skippedUploads).values({
			id: "expired-1",
			userId: USER_ID,
			cloudinaryPublicId: "receipts/user-1/old.jpg",
			createdAt: new Date(Date.now() - 2 * skippedUpload.SKIPPED_UPLOAD_TTL_MS),
			expiresAt: new Date(Date.now() - skippedUpload.SKIPPED_UPLOAD_TTL_MS),
		});

		await skippedUpload.sweepExpiredSkippedUploads(USER_ID);

		expect(deleteReceiptFile).toHaveBeenCalledWith("receipts/user-1/old.jpg");
		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});

	it("leaves a row that has not expired yet", async () => {
		await skippedUpload.recordSkippedUpload(USER_ID, "receipts/user-1/a.jpg");

		await skippedUpload.sweepExpiredSkippedUploads(USER_ID);

		expect(deleteReceiptFile).not.toHaveBeenCalled();
		await expect(db.select().from(schema.skippedUploads)).resolves.toHaveLength(
			1,
		);
	});

	it("does not touch another user's expired row", async () => {
		await db.insert(schema.skippedUploads).values({
			id: "expired-theirs",
			userId: OTHER_USER_ID,
			cloudinaryPublicId: "receipts/user-2/old.jpg",
			createdAt: new Date(Date.now() - 2 * skippedUpload.SKIPPED_UPLOAD_TTL_MS),
			expiresAt: new Date(Date.now() - skippedUpload.SKIPPED_UPLOAD_TTL_MS),
		});

		await skippedUpload.sweepExpiredSkippedUploads(USER_ID);

		expect(deleteReceiptFile).not.toHaveBeenCalled();
		await expect(db.select().from(schema.skippedUploads)).resolves.toHaveLength(
			1,
		);
	});

	// The regression this guards against: `clearSkippedUpload` is itself
	// best-effort, and its call can race a concurrent `recordSkippedUpload` for
	// the same file — so a row here can go stale even though `ingestReceiptFile`
	// tries to clear it on every success path. Without this check, the blob a
	// live pending review depends on would be deleted out from under it once
	// the stale row's TTL ran out.
	it("does not delete a blob a pending review has since claimed", async () => {
		await db.insert(schema.skippedUploads).values({
			id: "expired-claimed",
			userId: USER_ID,
			cloudinaryPublicId: "receipts/user-1/claimed.jpg",
			createdAt: new Date(Date.now() - 2 * skippedUpload.SKIPPED_UPLOAD_TTL_MS),
			expiresAt: new Date(Date.now() - skippedUpload.SKIPPED_UPLOAD_TTL_MS),
		});
		await db.insert(schema.pendingReceipts).values({
			id: "pending-1",
			userId: USER_ID,
			cloudinaryPublicId: "receipts/user-1/claimed.jpg",
			filename: "receipt.jpg",
			contentType: "image/jpeg",
			extracted: {},
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
		});

		await skippedUpload.sweepExpiredSkippedUploads(USER_ID);

		expect(deleteReceiptFile).not.toHaveBeenCalled();
		// The stale bookkeeping row is still reclaimed — only the blob it named
		// is spared.
		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});
});
