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
import type { ExtractedReceipt, ExtractionRecord } from "~/lib/openai.server";
import { createReceiptDraft, updateStore } from "~/lib/receipt-draft";

/**
 * These run against a real (temporary, local) libSQL database rather than a
 * fake, because the thing under test is precisely that the handoff survives
 * outside the process: an in-memory double would pass no matter what.
 */

const { deleteReceiptFile } = vi.hoisted(() => ({
	deleteReceiptFile: vi.fn(async (_publicId: string) => undefined),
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
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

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
});

describe("pending receipts", () => {
	it("keeps the record of how the extraction was made, and has none without one", async () => {
		const record: ExtractionRecord = {
			extractionModel: "extraction-model",
			extractionReasoningEffort: "medium",
			extractionPromptHash: "c94cac838173",
			classificationModel: "classification-model",
			classificationPromptHash: "0123456789ab",
			extractionOutput: { store: { name: "REWE" } },
			classificationOutput: { isPurchase: true, items: [] },
		};
		const withRecord = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "a.pdf",
			cloudinaryPublicId: "receipts/user-1/a.pdf",
			contentType: "application/pdf",
			extracted,
			extractionRecord: record,
		});
		const withoutRecord = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "b.pdf",
			cloudinaryPublicId: "receipts/user-1/b.pdf",
			contentType: "application/pdf",
			extracted,
		});

		expect(
			(await pendingReceipts.getPendingReceipt(withRecord, USER_ID))
				?.extractionRecord,
		).toEqual(record);
		expect(
			(await pendingReceipts.getPendingReceipt(withoutRecord, USER_ID))
				?.extractionRecord,
		).toBeNull();
	});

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

	it("keeps a review, and the PDF it holds, however old it gets", async () => {
		await db.insert(schema.pendingReceipts).values({
			id: "old-token",
			userId: USER_ID,
			filename: "old.pdf",
			cloudinaryPublicId: "receipts/user-1/old.pdf",
			contentType: "application/pdf",
			extracted,
			createdAt: new Date(Date.now() - ONE_YEAR_MS),
		});

		await expect(
			pendingReceipts.getPendingReceipt("old-token", USER_ID),
		).resolves.toMatchObject({ id: "old-token" });

		expect(deleteReceiptFile).not.toHaveBeenCalled();
	});

	it("parks a draft on the user's own review only", async () => {
		const token = await pendingReceipts.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.pdf",
			cloudinaryPublicId: "receipts/user-1/parked.pdf",
			contentType: "application/pdf",
			extracted,
		});
		await expect(
			pendingReceipts.getPendingReceipt(token, USER_ID),
		).resolves.toMatchObject({ draft: null });

		const draft = updateStore(createReceiptDraft(extracted), "name", "LIDL");
		await pendingReceipts.savePendingReceiptDraft(token, OTHER_USER_ID, draft);
		await expect(
			pendingReceipts.getPendingReceipt(token, USER_ID),
		).resolves.toMatchObject({ draft: null });

		await pendingReceipts.savePendingReceiptDraft(token, USER_ID, draft);
		const parked = await pendingReceipts.getPendingReceipt(token, USER_ID);
		expect(parked?.draft).toEqual(draft);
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

	it("discards several reviews and their files at once, skipping another user's", async () => {
		const upload = (userId: string, name: string) =>
			pendingReceipts.setPendingReceipt({
				userId,
				filename: name,
				cloudinaryPublicId: `receipts/${userId}/${name}`,
				contentType: "image/jpeg",
				extracted,
			});
		const first = await upload(USER_ID, "a.jpg");
		const second = await upload(USER_ID, "b.jpg");
		const kept = await upload(USER_ID, "c.jpg");
		const notMine = await upload(OTHER_USER_ID, "d.jpg");

		await pendingReceipts.discardPendingReceipts(
			[first, second, notMine, "already-gone"],
			USER_ID,
		);

		expect(deleteReceiptFile.mock.calls.map(([id]) => id).sort()).toEqual([
			"receipts/user-1/a.jpg",
			"receipts/user-1/b.jpg",
		]);
		const left = await pendingReceipts.listPendingReceipts(USER_ID);
		expect(left.map((entry) => entry.id)).toEqual([kept]);
		await expect(
			pendingReceipts.getPendingReceipt(notMine, OTHER_USER_ID),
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

	it("still lists a review left for a year", async () => {
		const old = await seed(
			USER_ID,
			"old.jpg",
			new Date(Date.now() - ONE_YEAR_MS),
		);
		const recent = await seed(USER_ID, "recent.jpg", new Date());

		await expect(
			pendingReceipts.listPendingReceipts(USER_ID),
		).resolves.toMatchObject([{ id: old }, { id: recent }]);
		expect(deleteReceiptFile).not.toHaveBeenCalled();
	});

	it("is empty when nothing is open", async () => {
		await expect(pendingReceipts.listPendingReceipts(USER_ID)).resolves.toEqual(
			[],
		);
	});

	it("listPendingReceiptIds matches the same order as ids only", async () => {
		const base = Date.now();
		const second = await seed(USER_ID, "b.jpg", new Date(base + 1000));
		const first = await seed(USER_ID, "a.jpg", new Date(base));
		await seed(OTHER_USER_ID, "theirs.jpg", new Date(base));

		await expect(
			pendingReceipts.listPendingReceiptIds(USER_ID),
		).resolves.toEqual([first, second]);
	});

	it("countPendingReceipts counts only this user's open reviews", async () => {
		await seed(USER_ID, "a.jpg", new Date());
		await seed(USER_ID, "b.jpg", new Date());
		await seed(OTHER_USER_ID, "theirs.jpg", new Date());

		await expect(pendingReceipts.countPendingReceipts(USER_ID)).resolves.toBe(
			2,
		);
		await expect(pendingReceipts.countPendingReceipts("nobody")).resolves.toBe(
			0,
		);
	});
});

describe("listPendingReceiptIdsByPublicId", () => {
	const open = (userId: string, publicId: string) =>
		pendingReceipts.setPendingReceipt({
			userId,
			filename: "a.jpg",
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			extracted,
		});

	it("finds the reviews open on the given files, and only this user's", async () => {
		const mine = await open(USER_ID, "receipts/shared/a");
		await open(USER_ID, "receipts/shared/not-asked-about");
		await open(OTHER_USER_ID, "receipts/shared/b");

		await expect(
			pendingReceipts.listPendingReceiptIdsByPublicId(USER_ID, [
				"receipts/shared/a",
				"receipts/shared/b",
				"receipts/shared/not-read-yet",
			]),
		).resolves.toEqual([mine]);
	});
});

describe("summarizeEmailedReceiptsSince", () => {
	const eqId = (id: string) => eq(schema.pendingReceipts.id, id);

	async function add(
		userId: string,
		source: "upload" | "email",
		createdAt: Date,
	): Promise<void> {
		const id = await pendingReceipts.setPendingReceipt({
			userId,
			filename: "r.pdf",
			cloudinaryPublicId: `receipts/${userId}/${createdAt.getTime()}.pdf`,
			contentType: "application/pdf",
			extracted,
			source,
		});
		await db.update(schema.pendingReceipts).set({ createdAt }).where(eqId(id));
	}

	const at = (iso: string) => new Date(iso);

	it("counts only this user's emailed reviews, with the newest arrival", async () => {
		await add(USER_ID, "email", at("2026-10-23T10:00:00Z"));
		await add(USER_ID, "email", at("2026-10-23T11:00:00Z"));
		await add(USER_ID, "upload", at("2026-10-23T12:00:00Z"));
		await add(OTHER_USER_ID, "email", at("2026-10-23T13:00:00Z"));

		await expect(
			pendingReceipts.summarizeEmailedReceiptsSince(USER_ID, null),
		).resolves.toEqual({ count: 2, latestAt: at("2026-10-23T11:00:00Z") });
	});

	it("counts only what arrived after the given time, not at it", async () => {
		await add(USER_ID, "email", at("2026-10-23T10:00:00Z"));
		await add(USER_ID, "email", at("2026-10-23T11:00:00Z"));

		await expect(
			pendingReceipts.summarizeEmailedReceiptsSince(
				USER_ID,
				at("2026-10-23T10:00:00Z"),
			),
		).resolves.toEqual({ count: 1, latestAt: at("2026-10-23T11:00:00Z") });
		await expect(
			pendingReceipts.summarizeEmailedReceiptsSince(
				USER_ID,
				at("2026-10-23T11:00:00Z"),
			),
		).resolves.toEqual({ count: 0, latestAt: null });
	});
});
