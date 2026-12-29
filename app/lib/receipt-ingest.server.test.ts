import { Buffer } from "node:buffer";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import OpenAI from "openai";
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
import type { ExtractedReceipt, ExtractionRecord } from "~/lib/openai.server";
import {
	NON_RECEIPT_MESSAGE,
	NonPurchaseError,
} from "~/lib/receipt-purchase-check";
import { FILE_TOO_LARGE_MESSAGE } from "~/lib/receipt-upload";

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

const { cloudinary, extractReceiptFromFile } = vi.hoisted(() => {
	const stored = new Map<string, Buffer>();
	return {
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
			storeReceiptPreview: vi.fn(async () => PREVIEW_URL),
			receiptJpegUrl: vi.fn(
				(publicId: string) => `https://cdn.test/${publicId}`,
			),
			uploadReceiptBuffer: vi.fn(async (publicId: string, data: Buffer) => {
				stored.set(publicId, data);
			}),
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
		receiptContentHash: (data: Buffer) =>
			createHash("sha256").update(data).digest("hex"),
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
type DbModule = typeof import("../../db");

let ingest: IngestModule;
let pending: PendingModule;
let receiptsServer: ReceiptsModule;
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
		isPurchase: true,
		items: [
			{
				rawName: "Banana",
				category: "PRODUCE",
				subcategory: "Fresh Fruit",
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

const record: ExtractionRecord = {
	extractionModel: "extraction-model",
	extractionReasoningEffort: "medium",
	extractionPromptHash: "c94cac838173",
	classificationModel: "classification-model",
	classificationPromptHash: "0123456789ab",
	extractionOutput: { store: { name: "Loja A" } },
	classificationOutput: { isPurchase: true, items: [] },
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

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	ingest = await import("~/lib/receipt-ingest.server");
	pending = await import("~/lib/pending-receipt.server");
	receiptsServer = await import("~/lib/receipts.server");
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
	extractReceiptFromFile.mockResolvedValue([{ extracted, record }]);
	await db.delete(schema.pendingReceipts);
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
			extracted,
			// Kept beside the extraction for the save to record, not inside it.
			extractionRecord: record,
		});
	});

	it("reports how many items don't reconcile", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockResolvedValue([
			{
				extracted: {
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
				record,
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
			// pointless, so the results row asks for a different file. The reason
			// is what the row is *called*: "Unsupported format", not the
			// "Couldn't read it" that every `replace` used to share.
			reason: "unsupported",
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

	it("calls it unverified, not a failure, when Cloudinary cannot answer", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		cloudinary.receiptFileExists.mockRejectedValueOnce({
			request_options: { auth: "key:secret" },
			error: { message: "Invalid Signature", http_code: 401 },
		});

		await expect(
			ingest.classifyReceiptFile(USER_ID, `receipts/${USER_ID}/unknown`),
		).resolves.toEqual({ kind: "unverified" });
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("HTTP 401: Invalid Signature"),
		);
		expect(String(warn.mock.calls[0]?.[0])).not.toContain("secret");

		warn.mockRestore();
	});

	it("still ingests an uploaded file when Cloudinary's check cannot answer", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { hash, fileType } = await upload(JPEG, "jpeg");
		cloudinary.receiptFileExists.mockRejectedValueOnce(
			new Error("Rate Limited"),
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: true,
		});

		warn.mockRestore();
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
				store: extracted.store.name.toUpperCase(),
				transactionDate: new Date(
					extracted.receipt.transactionDate,
				).toISOString(),
				totalPaidCents: extracted.receipt.totalPaidCents,
				currency: extracted.receipt.currency,
			},
		});
	});
});

describe("when extraction fails", () => {
	it("reclaims the uploaded file and reports the failure", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockRejectedValue(new Error("Model unavailable."));

		await expect(ingestOf(hash, fileType)).resolves.toEqual({
			ok: false,
			message: "Couldn't read this receipt. Try again.",
			status: 500,
			reason: "transient",
			fix: "retry",
		});

		expect(cloudinary.stored.has(publicId)).toBe(false);
	});

	// A coupon or information slip: Pass 2 said it is not a purchase and nothing
	// was paid, so `extractReceiptFromFile` threw a `NonPurchaseError`. Unlike a
	// transient model error, the file itself is the problem — the row asks for a
	// different one rather than a retry, and the blob is still reclaimed. The
	// reason is what lets the row say "Not a receipt" instead of claiming the
	// scanner failed to read a slip it read correctly.
	it("asks for a different file when the scan is not a purchase receipt", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockRejectedValue(new NonPurchaseError());

		await expect(ingestOf(hash, fileType)).resolves.toEqual({
			ok: false,
			message: NON_RECEIPT_MESSAGE,
			status: 400,
			reason: "not-a-receipt",
			fix: "replace",
		});

		expect(cloudinary.stored.has(publicId)).toBe(false);
	});

	// The refusal is recognised by its type, not by its wording. An ordinary
	// model error that happens to carry the same sentence is still a transient
	// failure — which is what frees `NON_RECEIPT_MESSAGE` to be reworded
	// without silently turning real refusals into retries that cannot work.
	it("does not read a plain error with the same text as a refusal", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockRejectedValue(new Error(NON_RECEIPT_MESSAGE));

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: false,
			status: 500,
			reason: "transient",
			fix: "retry",
		});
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

describe("what a failed file's row says", () => {
	const PLAIN = "Couldn't read this receipt. Try again.";

	beforeEach(() => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
	});

	it.each([
		[
			"an OpenAI error with a status",
			new OpenAI.APIError(
				429,
				undefined,
				"You exceeded your current quota.",
				new Headers(),
			),
		],
		["a timeout", new OpenAI.APIConnectionTimeoutError()],
		["a lost connection", new OpenAI.APIConnectionError({})],
	])("is plain for %s, and logs the detail", async (_, error) => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockRejectedValue(error);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			message: PLAIN,
			status: 500,
			fix: "retry",
		});
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining(error.message),
		);
	});

	it("is plain when the connection drops while converting a photo", async () => {
		const { publicId, hash, fileType } = await upload(HEIC, "heic");
		vi.spyOn(globalThis, "fetch").mockRejectedValue(
			new TypeError("fetch failed"),
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			message: PLAIN,
			status: 500,
			fix: "retry",
		});
		expect(cloudinary.stored.has(publicId)).toBe(false);
	});

	it("is plain when fetching the stored file fails", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		cloudinary.fetchReceiptOriginal.mockRejectedValueOnce(
			new TypeError("fetch failed"),
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			message: "Couldn't read the uploaded file. Try again.",
			status: 502,
		});
	});

	it.each([
		"Couldn't read this receipt. Try again, or try a clearer photo.",
		'"a.jpg" is priced in USD. Only EUR receipts can be added.',
		"Reading this receipt took too long. Try it on its own.",
		"Couldn't convert your photo. Try again.",
	])("keeps the app's own sentence: %s", async (message) => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockRejectedValue(new Error(message));

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({ message });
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
		extractReceiptFromFile.mockReturnValue(new Promise(() => undefined));

		const ingestion = ingestOf(hash, fileType);
		await vi.advanceTimersByTimeAsync(120_000);

		await expect(ingestion).resolves.toMatchObject({
			ok: false,
			status: 500,
		});
	});

	it("is still running before its timeout is up", async () => {
		const { hash, fileType } = await upload(JPEG, "jpeg");
		extractReceiptFromFile.mockReturnValue(new Promise(() => undefined));

		const settled = vi.fn();
		void ingestOf(hash, fileType).then(settled);
		await vi.advanceTimersByTimeAsync(119_000);

		expect(settled).not.toHaveBeenCalled();
	});
});

describe("ingesting bytes with no browser involved", () => {
	it("turns bytes into a review, tagged as an email", async () => {
		const result = await ingest.ingestReceiptBytes({
			userId: USER_ID,
			bytes: JPEG,
			filename: "receipt.jpg",
			source: { kind: "email", from: "shop@example.com", subject: "Receipt" },
		});

		expect(result).toEqual({
			ok: true,
			token: expect.any(String),
			needsReviewCount: 0,
		});
		if (!result.ok) return;
		await expect(
			pending.getPendingReceipt(result.token, USER_ID),
		).resolves.toMatchObject({
			source: "email",
			sourceFrom: "shop@example.com",
			sourceSubject: "Receipt",
		});
		await expect(uploadCount()).resolves.toBe(1);
	});

	it("leaves no file behind when the account was deleted meanwhile", async () => {
		await expect(
			ingest.ingestReceiptBytes({
				userId: "deleted-user",
				bytes: JPEG,
				filename: "receipt.jpg",
				source: { kind: "email", from: "shop@example.com" },
			}),
		).rejects.toThrow();

		expect(cloudinary.uploadReceiptBuffer).toHaveBeenCalledOnce();
		expect(cloudinary.stored.size).toBe(0);
	});

	it("rejects a format the app does not take, without spending quota", async () => {
		const result = await ingest.ingestReceiptBytes({
			userId: USER_ID,
			bytes: TEXT,
			filename: "receipt.txt",
			source: { kind: "email", from: "shop@example.com" },
		});

		expect(result).toMatchObject({
			ok: false,
			status: 400,
			reason: "unsupported",
		});
		expect(cloudinary.uploadReceiptBuffer).not.toHaveBeenCalled();
		await expect(uploadCount()).resolves.toBe(0);
	});

	it("rejects bytes over the size cap, without spending quota", async () => {
		const big = Buffer.concat([JPEG, Buffer.alloc(11 * 1024 * 1024)]);

		const result = await ingest.ingestReceiptBytes({
			userId: USER_ID,
			bytes: big,
			filename: "receipt.jpg",
			source: { kind: "email", from: "shop@example.com" },
		});

		expect(result).toMatchObject({
			ok: false,
			status: 400,
			reason: "too-large",
		});
		expect(cloudinary.uploadReceiptBuffer).not.toHaveBeenCalled();
		await expect(uploadCount()).resolves.toBe(0);
	});

	it("refuses a duplicate of an already-saved receipt without spending quota", async () => {
		const { publicId } = await upload(JPEG, "jpeg");
		await receiptsServer.persistExtractedReceipts(
			[
				{
					data: extracted,
					source: {
						publicId,
						filename: "receipt.jpg",
						contentType: "image/jpeg",
					},
				},
			],
			USER_ID,
		);

		const result = await ingest.ingestReceiptBytes({
			userId: USER_ID,
			bytes: JPEG,
			filename: "receipt.jpg",
			source: { kind: "email", from: "shop@example.com" },
		});

		expect(result).toMatchObject({
			ok: false,
			status: 409,
			reason: "duplicate",
		});
		expect(cloudinary.uploadReceiptBuffer).not.toHaveBeenCalled();
		await expect(uploadCount()).resolves.toBe(0);
	});

	it("resolves to the open review of an already-pending file without spending quota", async () => {
		const { publicId } = await upload(JPEG, "jpeg");
		const token = await pending.setPendingReceipt({
			userId: USER_ID,
			filename: "receipt.jpg",
			cloudinaryPublicId: publicId,
			contentType: "image/jpeg",
			extracted,
		});

		const result = await ingest.ingestReceiptBytes({
			userId: USER_ID,
			bytes: JPEG,
			filename: "receipt.jpg",
			source: { kind: "email", from: "shop@example.com" },
		});

		expect(result).toEqual({ ok: true, token, needsReviewCount: 0 });
		expect(cloudinary.uploadReceiptBuffer).not.toHaveBeenCalled();
		expect(extractReceiptFromFile).not.toHaveBeenCalled();
		await expect(uploadCount()).resolves.toBe(0);
	});
});

describe("the size cap on the fetched copy", () => {
	// The one fetch failure worth deleting the blob over: a client that
	// ignored `MAX_FILE_SIZE_BYTES` when it uploaded. Every other fetch
	// failure should leave the file for a retry to read, not erase it.
	it("deletes the oversized blob and reports 400, not 502", async () => {
		const { publicId, hash, fileType } = await upload(JPEG, "jpeg");
		cloudinary.fetchReceiptOriginal.mockRejectedValueOnce(
			new Error(FILE_TOO_LARGE_MESSAGE),
		);

		await expect(ingestOf(hash, fileType)).resolves.toMatchObject({
			ok: false,
			status: 400,
			reason: "too-large",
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
