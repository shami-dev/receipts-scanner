import { Buffer } from "node:buffer";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import type { ExtractedReceipt } from "~/lib/openai.server";

/**
 * Ingestion is where the app stops trusting the browser.
 *
 * Moving the upload into the browser moved four claims with it — which file,
 * whose it is, what is in it, and what format it is — and every one of them
 * now arrives as an assertion rather than as bytes in our own request body.
 * These tests are about the checks that turn those claims back into facts, so
 * Cloudinary is a `Map` of stored blobs and OpenAI is a stub, while the
 * database is the real (temporary, local) libSQL file the other server tests
 * use: the duplicate, resume and quota decisions are all rows.
 */

const PREVIEW_URL = "https://res.cloudinary.test/image/upload/w_1200/x.jpg";

const { cloudinary, extractReceiptFromFile, PHASH } = vi.hoisted(() => {
	const stored = new Map<string, Buffer>();
	/** A stand-in for whatever hex string Cloudinary's phash would be. */
	const PHASH = "d09d0f6b3a1c8e42";
	return {
		PHASH,
		extractReceiptFromFile: vi.fn(),
		cloudinary: {
			stored,
			fetchReceiptOriginal: vi.fn(async (publicId: string) => {
				const data = stored.get(publicId);
				if (!data) throw new Error("Could not read the uploaded file (404).");
				return data;
			}),
			receiptFileExists: vi.fn(async (publicId: string) =>
				stored.has(publicId),
			),
			deleteReceiptFile: vi.fn(async (publicId: string) => {
				stored.delete(publicId);
			}),
			// `pending-receipt.server.ts` and `skipped-upload.server.ts` call this
			// shared wrapper rather than `deleteReceiptFile` directly; delegate so
			// assertions against the latter still see those calls.
			deleteReceiptFileBestEffort: vi.fn(async (publicId: string) => {
				stored.delete(publicId);
			}),
			storeReceiptPreview: vi.fn(async () => PREVIEW_URL),
			receiptPhash: vi.fn(async (): Promise<string | undefined> => PHASH),
			receiptJpegUrl: vi.fn(
				(publicId: string) => `https://cdn.test/${publicId}`,
			),
		},
	};
});

// `receiptPublicId` and `receiptStoredPublicId` are deliberately the real
// computation rather than stubs: they are the identity check itself, and a
// stub would make every "the client lied" test below pass for the wrong
// reason.
vi.mock("~/lib/cloudinary.server", async () => {
	const { createHash } = await import("node:crypto");
	const { EXTENSION_BY_TYPE, RESOURCE_TYPE_BY_TYPE } = await import(
		"~/lib/file-type"
	);
	// Mirror the real rule: Cloudinary keeps the extension in a `raw` (PDF) id
	// and stores an image at the bare id.
	const storedId = (
		userId: string,
		contentHash: string,
		fileType: keyof typeof EXTENSION_BY_TYPE,
	) => {
		const base = `receipts/${userId}/${contentHash}`;
		return RESOURCE_TYPE_BY_TYPE[fileType] === "raw"
			? `${base}.${EXTENSION_BY_TYPE[fileType]}`
			: base;
	};
	return {
		...cloudinary,
		receiptPublicId: (
			data: Buffer,
			userId: string,
			fileType: keyof typeof EXTENSION_BY_TYPE,
		) =>
			storedId(
				userId,
				createHash("sha256").update(data).digest("hex"),
				fileType,
			),
		receiptStoredPublicId: storedId,
	};
});

vi.mock("~/lib/openai.server", () => ({ extractReceiptFromFile }));

const directory = mkdtempSync(join(tmpdir(), "receipt-ingest-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Set before anything imports db/config.ts, which resolves the target once at
// module scope.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type IngestModule = typeof import("~/lib/receipt-ingest.server");
type PendingModule = typeof import("~/lib/pending-receipt.server");
type ReceiptsModule = typeof import("~/lib/receipts.server");
type SkippedUploadModule = typeof import("~/lib/skipped-upload.server");
type DbModule = typeof import("../../db");

let ingest: IngestModule;
let pending: PendingModule;
let receiptsServer: ReceiptsModule;
let skippedUpload: SkippedUploadModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";

/** Magic bytes plus filler, so each fixture has its own content hash. */
function fileOf(header: number[], filler: string): Buffer {
	return Buffer.concat([Buffer.from(header), Buffer.from(filler)]);
}

const JPEG = fileOf([0xff, 0xd8, 0xff], "a jpeg");
const PNG = fileOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "a png");
const PDF = Buffer.from("%PDF-1.7\nreceipt");
const HEIC = Buffer.concat([
	Buffer.from([0, 0, 0, 0x18]),
	Buffer.from("ftypheic"),
	Buffer.from("a heic photo"),
]);
const TEXT = Buffer.from("just some text, no magic bytes here");

const extracted: ExtractedReceipt = {
	store: { name: "Loja A", address: null },
	receipt: {
		transactionDate: "2026-08-20",
		totalPaidCents: 100,
		currency: "EUR",
		receiptKind: "grocery",
		pantryRelevant: true,
		items: [
			{
				rawName: "Banana",
				category: "PROD",
				subcategory: "Fruits",
				productType: "Banana",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 100,
				grossPriceCents: 100,
				discountCents: 0,
				totalPriceCents: 100,
				taxClass: "A",
				taxRatePercent: 6,
				pantryRelevant: true,
			},
		],
	},
};

type FileType = "pdf" | "jpeg" | "png" | "heic";

/** Puts a file where the browser would have put it, and names that place. */
async function upload(
	data: Buffer,
	fileType: FileType,
): Promise<{ publicId: string; hash: string; fileType: FileType }> {
	const { createHash } = await import("node:crypto");
	const cloudinaryServer = await import("~/lib/cloudinary.server");
	const hash = createHash("sha256").update(data).digest("hex");
	// Same rule as the app: a PDF keeps its extension, an image is stored bare.
	const publicId = cloudinaryServer.receiptStoredPublicId(
		USER_ID,
		hash,
		fileType,
	);
	cloudinary.stored.set(publicId, data);
	return { publicId, hash, fileType };
}

function ingestOf(hash: string, fileType: FileType, discardPending = false) {
	return ingest.ingestReceiptFile({
		hash,
		fileType,
		filename: "receipt.jpg",
		userId: USER_ID,
		discardPending,
	});
}

async function uploadCount(): Promise<number> {
	const rows = await db.select().from(schema.dailyUsage);
	return rows
		.filter((row) => row.kind === "receipt_upload")
		.reduce((sum, row) => sum + row.count, 0);
}

async function nearDuplicateCheckCount(): Promise<number> {
	const rows = await db.select().from(schema.dailyUsage);
	return rows
		.filter((row) => row.kind === "near_duplicate_check")
		.reduce((sum, row) => sum + row.count, 0);
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	ingest = await import("~/lib/receipt-ingest.server");
	pending = await import("~/lib/pending-receipt.server");
	receiptsServer = await import("~/lib/receipts.server");
	skippedUpload = await import("~/lib/skipped-upload.server");
	({ db, schema } = await import("../../db"));

	await db
		.insert(schema.user)
		.values({ id: USER_ID, email: "one@example.com" });
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
	vi.clearAllMocks();
	cloudinary.stored.clear();
	extractReceiptFromFile.mockResolvedValue([extracted]);
	await db.delete(schema.pendingReceipts);
	await db.delete(schema.skippedUploads);
	await db.delete(schema.receiptItems);
	await db.delete(schema.receipts);
	await db.delete(schema.dailyUsage);
	await db.delete(schema.productAliases);
	await db.delete(schema.products);
	await db.delete(schema.productTypes);
	await db.delete(schema.subcategories);
	await db.delete(schema.categories);
	await db.delete(schema.stores);
});

describe("ingesting a file the browser uploaded", () => {
	it("turns a stored file into a review", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");

		const result = await ingestOf(hash, fileType);

		expect(result).toEqual({
			ok: true,
			token: expect.any(String),
			needsReviewCount: 0,
		});
		if (!result.ok) return;
		await expect(
			pending.getPendingReceipt(result.token, USER_ID),
		).resolves.toMatchObject({
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			previewUrl: PREVIEW_URL,
			// Captured from Cloudinary at ingest and kept on the pending row.
			perceptualHash: PHASH,
			extracted,
		});
		expect(cloudinary.receiptPhash).toHaveBeenCalledWith(publicId);
	});

	it("keeps the review even when Cloudinary produced no perceptual hash", async () => {
		cloudinary.receiptPhash.mockResolvedValueOnce(undefined);
		const { hash, fileType } = await upload(JPEG, "jpeg");

		const result = await ingestOf(hash, fileType);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		await expect(
			pending.getPendingReceipt(result.token, USER_ID),
		).resolves.toMatchObject({ perceptualHash: null });
	});

	it("reports how many items don't reconcile", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockResolvedValue([
			{
				...extracted,
				receipt: {
					...extracted.receipt,
					reconciliation: {
						ok: false,
						failures: [
							{ oracle: "total", message: "Banana totals don't add up." },
							{ oracle: "ean", message: "Banana has an invalid EAN." },
						],
					},
				},
			},
		]);

		const result = await ingestOf(hash, fileType);

		expect(result).toEqual({
			ok: true,
			token: expect.any(String),
			needsReviewCount: 2,
		});
	});

	it("reads a HEIC through Cloudinary's JPEG rendering of it", async () => {
		const { publicId, hash, fileType } = await upload(HEIC, "heic");
		const converted = Buffer.from("decoded jpeg bytes");
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(converted)),
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: true,
		});

		expect(cloudinary.receiptJpegUrl).toHaveBeenCalledWith(publicId);
		expect(extractReceiptFromFile).toHaveBeenCalledWith(
			[expect.objectContaining({ mimeType: "image/jpeg", data: converted })],
			USER_ID,
		);
		vi.unstubAllGlobals();
	});

	it("stores a PDF under its own content type", async () => {
		const { publicId, hash, fileType } = await upload(PDF, "pdf");

		const result = await ingestOf(hash, fileType);

		expect(result.ok).toBe(true);
		expect(cloudinary.storeReceiptPreview).toHaveBeenCalledWith(
			PDF,
			publicId,
			"pdf",
		);
	});
});

describe("what the browser is not trusted about", () => {
	// There is no `publicId` field to lie about any more — the id is derived
	// from `userId` on the server, so a client cannot point ingestion at a
	// path outside its own prefix by construction. What is left to check is
	// the pieces the client still supplies: the hash and the declared format.
	it("refuses a malformed hash without touching Cloudinary", async () => {
		await expect(
			ingest.ingestReceiptFile({
				hash: "not-a-hash",
				fileType: "jpeg",
				filename: "receipt.jpg",
				userId: USER_ID,
			}),
		).resolves.toMatchObject({ ok: false, status: 400 });

		expect(cloudinary.fetchReceiptOriginal).not.toHaveBeenCalled();
		expect(extractReceiptFromFile).not.toHaveBeenCalled();
	});

	it("refuses a hash with nothing stored behind it", async () => {
		await expect(ingestOf("0".repeat(64), "jpeg")).resolves.toMatchObject({
			ok: false,
			status: 400,
		});

		expect(extractReceiptFromFile).not.toHaveBeenCalled();
	});

	it("rejects bytes whose hash is not the one it was checked against", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		cloudinary.stored.set(publicId, PNG);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: false,
			status: 400,
		});

		expect(extractReceiptFromFile).not.toHaveBeenCalled();
		expect(cloudinary.deleteReceiptFile).toHaveBeenCalledWith(publicId);
	});

	// A lie that crosses Cloudinary resource types — an image declared as a PDF
	// — lands the bytes at an id the content does not produce (`raw` keeps the
	// `.pdf`, an image is bare), so the identity check still catches it.
	it("rejects an image uploaded under a PDF's extension", async () => {
		const { hash } = await upload(JPEG, "pdf");

		await expect(ingestOf(hash, "pdf")).resolves.toMatchObject({
			ok: false,
			status: 400,
		});

		expect(extractReceiptFromFile).not.toHaveBeenCalled();
	});

	// A lie *within* the image types (a JPEG declared as PNG) is harmless and
	// no longer rejected: the stored id is the bare content hash either way, and
	// `detectFileType` re-derives the real format from the bytes before anything
	// downstream uses it.
	it("corrects a wrong image-format declaration rather than rejecting it", async () => {
		const { hash } = await upload(JPEG, "png");

		await expect(ingestOf(hash, "png")).resolves.toMatchObject({ ok: true });
	});

	it("rejects a format the app does not take", async () => {
		const { hash } = await upload(TEXT, "jpeg");

		await expect(ingestOf(hash, "jpeg")).resolves.toMatchObject({
			ok: false,
			status: 400,
			// The file itself is unreadable — a retry of the same bytes is
			// pointless, so the results row asks for a different file.
			fix: "replace",
		});

		expect(extractReceiptFromFile).not.toHaveBeenCalled();
	});

	// Ingestion does not touch the quota at all any more: several of these run
	// at once and the cap is claimed for the whole batch, atomically, by the
	// caller before the first extraction starts. Asserted here so a per-file
	// charge cannot creep back in and quietly double-count a batch.
	it("charges no upload slot — the batch caller claims them", async () => {
		const { hash } = await upload(TEXT, "jpeg");

		await ingestOf(hash, "jpeg");

		await expect(uploadCount()).resolves.toBe(0);
	});
});

describe("a file that is already known", () => {
	it("refuses one a saved receipt already came from", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		await receiptsServer.persistExtractedReceipts(
			[
				{
					data: extracted,
					source: {
						publicId,
						filename: "receipt.jpg",
						contentType: "image/jpeg",
						perceptualHash: null,
					},
				},
			],
			USER_ID,
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: false,
			status: 409,
		});

		expect(extractReceiptFromFile).not.toHaveBeenCalled();
		// The blob is the saved receipt's dedupe record — it must outlive a
		// rejected re-upload of itself.
		expect(cloudinary.stored.has(publicId)).toBe(true);
	});

	it("returns the open review rather than extracting a second time", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		const token = await pending.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			extracted,
		});

		await expect(ingestOf(hash, fileType)).resolves.toEqual({
			ok: true,
			token,
			needsReviewCount: 0,
		});

		expect(extractReceiptFromFile).not.toHaveBeenCalled();
	});

	// The blob is content-addressed, so the file the browser just re-uploaded
	// is the same file the abandoned draft was made from. Deleting it here —
	// which is what "discard" used to mean — would delete the bytes the fresh
	// extraction is about to read.
	it("starts over on the stored file without deleting it", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		const stale = await pending.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			extracted,
		});

		const result = await ingestOf(hash, fileType, true);

		expect(result).toEqual({
			ok: true,
			token: expect.any(String),
			needsReviewCount: 0,
		});
		if (!result.ok) return;
		expect(result.token).not.toBe(stale);
		expect(extractReceiptFromFile).toHaveBeenCalledTimes(1);
		expect(cloudinary.stored.has(publicId)).toBe(true);
		await expect(
			pending.getPendingReceipt(stale, USER_ID),
		).resolves.toBeUndefined();
	});

	// The race the browser upload introduces: two ingests of the same file —
	// two tabs, a retry after a slow extraction — can both see "no row yet"
	// and both extract, but only one insert wins the row's unique index. The
	// loser must resume the winner's review, not delete the blob the winner's
	// review now depends on.
	it("resumes the winner of a race instead of deleting the blob", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		const winnerToken = await pending.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			extracted,
		});

		// The loser's own read of `pending_receipts` happened before the winner's
		// row existed — simulated by making just the first lookup (the one
		// `classifyReceiptFile` runs) come back empty, so this ingest proceeds
		// to extract and only then collides on the insert.
		const findSpy = vi
			.spyOn(pending, "findPendingReceiptByPublicId")
			.mockResolvedValueOnce(undefined);
		const setSpy = vi
			.spyOn(pending, "setPendingReceipt")
			.mockRejectedValueOnce(
				new Error(
					"UNIQUE constraint failed: pending_receipts.user_id, pending_receipts.cloudinary_public_id",
				),
			);

		const result = await ingestOf(hash, fileType);

		expect(result).toEqual({
			ok: true,
			token: winnerToken,
			needsReviewCount: 0,
		});
		expect(cloudinary.stored.has(publicId)).toBe(true);

		findSpy.mockRestore();
		setSpy.mockRestore();
	});

	it("reports the winner's needsReviewCount, not the loser's", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		const winnerToken = await pending.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			extracted: {
				...extracted,
				receipt: {
					...extracted.receipt,
					reconciliation: {
						ok: false,
						failures: [
							{ oracle: "total", message: "Banana totals don't add up." },
						],
					},
				},
			},
		});

		const findSpy = vi
			.spyOn(pending, "findPendingReceiptByPublicId")
			.mockResolvedValueOnce(undefined);
		const setSpy = vi
			.spyOn(pending, "setPendingReceipt")
			.mockRejectedValueOnce(
				new Error(
					"UNIQUE constraint failed: pending_receipts.user_id, pending_receipts.cloudinary_public_id",
				),
			);

		const result = await ingestOf(hash, fileType);

		expect(result).toEqual({
			ok: true,
			token: winnerToken,
			needsReviewCount: 1,
		});

		findSpy.mockRestore();
		setSpy.mockRestore();
	});
});

describe("classifying a stored file", () => {
	it("calls a blob nothing references an orphan, not a duplicate", async () => {
		const { publicId } = await upload(JPEG, "jpeg");

		await expect(
			ingest.classifyReceiptFile(USER_ID, publicId),
		).resolves.toEqual({ kind: "orphan" });
	});

	it("calls an id with nothing behind it new", async () => {
		await expect(
			ingest.classifyReceiptFile(USER_ID, `receipts/${USER_ID}/nothing.jpg`),
		).resolves.toEqual({ kind: "new" });
	});

	it("names the saved receipt a duplicate's bytes already produced", async () => {
		const { publicId } = await upload(JPEG, "jpeg");
		await receiptsServer.persistExtractedReceipts(
			[
				{
					data: extracted,
					source: {
						publicId,
						filename: "receipt.jpg",
						contentType: "image/jpeg",
						perceptualHash: null,
					},
				},
			],
			USER_ID,
		);

		await expect(
			ingest.classifyReceiptFile(USER_ID, publicId),
		).resolves.toEqual({
			kind: "saved",
			receipt: {
				store: extracted.store.name,
				transactionDate: new Date(
					extracted.receipt.transactionDate,
				).toISOString(),
				totalPaidCents: extracted.receipt.totalPaidCents,
				currency: extracted.receipt.currency,
			},
		});
	});
});

/** Saves a receipt whose source file is `publicId`, with a perceptual hash. */
async function saveWithHash(
	publicId: string,
	perceptualHash: string,
): Promise<void> {
	await receiptsServer.persistExtractedReceipts(
		[
			{
				data: extracted,
				source: {
					publicId,
					filename: "receipt.jpg",
					contentType: "image/jpeg",
					perceptualHash,
				},
			},
		],
		USER_ID,
	);
}

function refOf(
	hash: string,
	fileType: FileType,
	overrides: { forceIngest?: boolean } = {},
) {
	return { hash, fileType, filename: "receipt.jpg", ...overrides };
}

describe("classifying a file by perceptual hash", () => {
	it("skips Cloudinary entirely when there is nothing saved to compare against", async () => {
		const { publicId } = await upload(JPEG, "jpeg");

		await expect(
			ingest.classifyReceiptFileByPhash(publicId, []),
		).resolves.toBeUndefined();
		expect(cloudinary.receiptPhash).not.toHaveBeenCalled();
	});

	it("matches a candidate within the distance budget", async () => {
		const { publicId } = await upload(JPEG, "jpeg");
		const candidate = {
			id: "r1",
			store: "Loja A",
			transactionDate: new Date("2026-08-01"),
			totalPaidCents: 100,
			currency: "EUR",
			perceptualHash: PHASH,
			sourcePublicId: null,
		};

		await expect(
			ingest.classifyReceiptFileByPhash(publicId, [candidate]),
		).resolves.toEqual(candidate);
	});

	it("does not match a candidate outside the distance budget", async () => {
		const { publicId } = await upload(JPEG, "jpeg");
		const candidate = {
			id: "r1",
			store: "Loja A",
			transactionDate: new Date("2026-08-01"),
			totalPaidCents: 100,
			currency: "EUR",
			perceptualHash: "ffffffffffffffff", // as far from PHASH as a hash gets
			sourcePublicId: null,
		};

		await expect(
			ingest.classifyReceiptFileByPhash(publicId, [candidate]),
		).resolves.toBeUndefined();
	});
});

describe("partitioning a batch by near-duplicate", () => {
	it("scans everything when the user has no saved receipts yet", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");

		await expect(
			ingest.partitionByNearDuplicate(USER_ID, [refOf(hash, fileType)]),
		).resolves.toEqual({ toScan: [refOf(hash, fileType)], skipped: [] });
		expect(cloudinary.receiptPhash).not.toHaveBeenCalled();
	});

	it("charges nothing against its own quota when there is nothing to compare against", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");

		await ingest.partitionByNearDuplicate(USER_ID, [refOf(hash, fileType)]);

		await expect(nearDuplicateCheckCount()).resolves.toBe(0);
	});

	it("charges nothing for a file the user already chose to scan anyway", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const { hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType, { forceIngest: true });

		await ingest.partitionByNearDuplicate(USER_ID, [ref]);

		// forceIngest never calls classifyReceiptFileByPhash, so it never spends
		// an Admin API call — charging its own quota for one would bound a call
		// that was never going to happen.
		await expect(nearDuplicateCheckCount()).resolves.toBe(0);
	});

	it("skips a file whose photo matches one already saved", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const { hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType);

		const result = await ingest.partitionByNearDuplicate(USER_ID, [ref]);

		expect(result.toScan).toEqual([]);
		expect(result.skipped).toMatchObject([
			{ ref, exact: false, receipt: { store: "Loja A" } },
		]);
	});

	it("labels an exact re-upload of the saved file as certain, not a guess", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		await saveWithHash(publicId, PHASH);
		const ref = refOf(hash, fileType);

		const result = await ingest.partitionByNearDuplicate(USER_ID, [ref]);

		expect(result.skipped).toMatchObject([{ exact: true }]);
	});

	it("scans a file whose photo does not resemble anything saved", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, "ffffffffffffffff");
		const { hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType);

		await expect(
			ingest.partitionByNearDuplicate(USER_ID, [ref]),
		).resolves.toEqual({ toScan: [ref], skipped: [] });
	});

	it("lets forceIngest bypass the check for a file the user chose to scan anyway", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const { hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType, { forceIngest: true });

		await expect(
			ingest.partitionByNearDuplicate(USER_ID, [ref]),
		).resolves.toEqual({ toScan: [ref], skipped: [] });
	});

	it("keeps the batch's original order across a mix of scanned and skipped files", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const matching1 = await upload(JPEG, "jpeg");
		const clear = await upload(HEIC, "heic");
		cloudinary.receiptPhash.mockResolvedValueOnce(PHASH); // matching1
		cloudinary.receiptPhash.mockResolvedValueOnce(undefined); // clear
		const matching2 = await upload(fileOf([0xff, 0xd8, 0xff], "b"), "jpeg");
		cloudinary.receiptPhash.mockResolvedValueOnce(PHASH); // matching2

		const refs = [
			refOf(matching1.hash, "jpeg"),
			refOf(clear.hash, "heic"),
			refOf(matching2.hash, "jpeg"),
		];

		const result = await ingest.partitionByNearDuplicate(USER_ID, refs);

		expect(result.toScan).toEqual([refs[1]]);
		expect(result.skipped.map((s) => s.ref)).toEqual([refs[0], refs[2]]);
	});

	it("degrades to scanning everything when the phash lookup itself fails", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const { hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType);
		cloudinary.receiptPhash.mockRejectedValueOnce(new Error("rate limited"));

		await expect(
			ingest.partitionByNearDuplicate(USER_ID, [ref]),
		).resolves.toEqual({ toScan: [ref], skipped: [] });
	});

	it("degrades to scanning everything once its own quota is spent", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const { hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType);
		const today = new Date().toISOString().slice(0, 10);
		await db.insert(schema.dailyUsage).values({
			userId: USER_ID,
			day: today,
			kind: "near_duplicate_check",
			count: 60, // the daily limit — nothing left for this batch
		});

		await expect(
			ingest.partitionByNearDuplicate(USER_ID, [ref]),
		).resolves.toEqual({ toScan: [ref], skipped: [] });
		expect(cloudinary.receiptPhash).not.toHaveBeenCalled();
	});

	// A skipped file never becomes a `pending_receipts` row, so without this
	// tracking nothing would ever reclaim its blob.
	it("tracks a near match's blob so it can be swept later", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType);

		await ingest.partitionByNearDuplicate(USER_ID, [ref]);

		await expect(
			db.select().from(schema.skippedUploads),
		).resolves.toMatchObject([
			{ userId: USER_ID, cloudinaryPublicId: publicId },
		]);
	});

	// An exact match reuses the already-saved receipt's own content-addressed
	// blob — there is no new upload to track, and tracking it anyway would let
	// a later sweep delete a live receipt's photo.
	it("does not track an exact match's blob", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		await saveWithHash(publicId, PHASH);
		const ref = refOf(hash, fileType);

		await ingest.partitionByNearDuplicate(USER_ID, [ref]);

		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});

	it("sweeps an expired skipped-upload's blob on every call, even one that skips nothing new", async () => {
		await db.insert(schema.skippedUploads).values({
			id: "expired-1",
			userId: USER_ID,
			cloudinaryPublicId: "receipts/user-1/old.jpg",
			createdAt: new Date(Date.now() - 1000),
			expiresAt: new Date(Date.now() - 1000),
		});
		const { hash, fileType } = await upload(JPEG, "jpeg");

		await ingest.partitionByNearDuplicate(USER_ID, [refOf(hash, fileType)]);

		expect(cloudinary.deleteReceiptFileBestEffort).toHaveBeenCalledWith(
			"receipts/user-1/old.jpg",
		);
	});
});

describe("clearing a skipped-upload record once its file is actually ingested", () => {
	it("clears the record once the file it was tracking gets ingested", async () => {
		const saved = await upload(PNG, "png");
		await saveWithHash(saved.publicId, PHASH);
		const { hash, fileType } = await upload(JPEG, "jpeg");
		const ref = refOf(hash, fileType);
		await ingest.partitionByNearDuplicate(USER_ID, [ref]);
		await expect(db.select().from(schema.skippedUploads)).resolves.toHaveLength(
			1,
		);

		// "Scan anyway" resubmits the same hash/fileType with forceIngest set on
		// the ref passed to `partitionByNearDuplicate` — `ingestReceiptFile`
		// itself takes no `forceIngest` flag, so calling it plainly is the
		// faithful stand-in for that resubmission.
		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: true,
		});

		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});

	it("clears the record for the winner's blob when this ingest loses a race", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		const winnerToken = await pending.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			extracted,
		});
		await skippedUpload.recordSkippedUpload(USER_ID, publicId);

		const findSpy = vi
			.spyOn(pending, "findPendingReceiptByPublicId")
			.mockResolvedValueOnce(undefined);
		const setSpy = vi
			.spyOn(pending, "setPendingReceipt")
			.mockRejectedValueOnce(
				new Error(
					"UNIQUE constraint failed: pending_receipts.user_id, pending_receipts.cloudinary_public_id",
				),
			);

		await expect(ingestOf(hash, fileType)).resolves.toEqual({
			ok: true,
			token: winnerToken,
			needsReviewCount: 0,
		});

		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);

		findSpy.mockRestore();
		setSpy.mockRestore();
	});

	// The other half of the regression `skipped-upload.server.test.ts` covers
	// for a pending review: a `clearSkippedUpload` call can fail (it is
	// best-effort) or lose a race to a concurrent `recordSkippedUpload`, so a
	// row can go stale even though this file has since been saved as a
	// receipt. The sweep must not delete that receipt's photo out from under
	// it just because a bookkeeping row was never cleared.
	it("does not let a stale record delete a blob a saved receipt has since claimed", async () => {
		const { publicId } = await upload(JPEG, "jpeg");
		await saveWithHash(publicId, PHASH);
		await db.insert(schema.skippedUploads).values({
			id: "stale",
			userId: USER_ID,
			cloudinaryPublicId: publicId,
			createdAt: new Date(Date.now() - 1000),
			expiresAt: new Date(Date.now() - 1000),
		});

		// An empty batch still runs the sweep — see the doc comment on
		// `partitionByNearDuplicate` — which is all this test needs to exercise.
		await ingest.partitionByNearDuplicate(USER_ID, []);

		expect(cloudinary.deleteReceiptFileBestEffort).not.toHaveBeenCalledWith(
			publicId,
		);
		expect(cloudinary.stored.has(publicId)).toBe(true);
	});
});

describe("when extraction fails", () => {
	it("reclaims the uploaded file and reports the failure", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockRejectedValue(new Error("Model unavailable."));

		await expect(ingestOf(hash, fileType)).resolves.toEqual({
			ok: false,
			message: "Model unavailable.",
			status: 500,
			fix: "retry",
		});

		expect(cloudinary.stored.has(publicId)).toBe(false);
	});

	// "Scan anyway" retries a file this same near-duplicate check is still
	// tracking — if the retry then fails, the blob it names is gone (asserted
	// above), and the stale tracking row must go with it, not survive for
	// another 30 days pointing at nothing.
	it("also releases a skipped-upload record for the file it just deleted", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		await skippedUpload.recordSkippedUpload(USER_ID, publicId);
		extractReceiptFromFile.mockRejectedValue(new Error("Model unavailable."));

		await ingestOf(hash, fileType);

		await expect(db.select().from(schema.skippedUploads)).resolves.toEqual([]);
	});

	// A failed extraction was still paid for, and its slot is not refunded —
	// that would make "cause an error" the way around the daily cap. The slot
	// is claimed by the caller before ingestion starts, so what this asserts
	// is that failing here does not reach back and undo it.
	it("does not refund the slot the caller claimed", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockRejectedValue(new Error("Model unavailable."));

		await ingestOf(hash, fileType);

		await expect(uploadCount()).resolves.toBe(0);
	});
});

/**
 * Five of these run at once inside a single 300s function. Without a per-file
 * ceiling, one hung OpenAI request would hold `Promise.all` open until Vercel
 * killed the whole invocation — taking down the four extractions that had
 * already succeeded and been paid for.
 */
describe("an extraction that never comes back", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("gives up on the file instead of holding the batch open", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		// Never settles — the shape of a request that hangs rather than fails.
		extractReceiptFromFile.mockReturnValue(new Promise(() => {}));

		const ingestion = ingestOf(hash, fileType);
		await vi.advanceTimersByTimeAsync(120_000);

		await expect(ingestion).resolves.toMatchObject({
			ok: false,
			status: 500,
		});
	});

	it("is still running before its timeout is up", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockReturnValue(new Promise(() => {}));

		const settled = vi.fn();
		void ingestOf(hash, fileType).then(settled);
		await vi.advanceTimersByTimeAsync(119_000);

		expect(settled).not.toHaveBeenCalled();
	});
});

describe("the size cap on the fetched copy", () => {
	// The one fetch failure worth deleting the blob over: a client that
	// ignored `MAX_FILE_SIZE_BYTES` when it uploaded. Every other fetch
	// failure should leave the file for a retry to read, not erase it.
	it("deletes the oversized blob and reports 400, not 502", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		cloudinary.fetchReceiptOriginal.mockRejectedValueOnce(
			new Error("File is too large. Please keep it under 10 MB."),
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: false,
			status: 400,
			fix: "replace",
		});

		expect(cloudinary.stored.has(publicId)).toBe(false);
		expect(extractReceiptFromFile).not.toHaveBeenCalled();
	});

	it("leaves the blob alone on a transient fetch failure", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		cloudinary.fetchReceiptOriginal.mockRejectedValueOnce(
			new Error("Could not read the uploaded file (503)."),
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: false,
			status: 502,
		});

		expect(cloudinary.stored.has(publicId)).toBe(true);
	});
});
