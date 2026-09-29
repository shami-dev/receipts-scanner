import { Buffer } from "node:buffer";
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
import type {
	InboundAttachment,
	InboundEmailHandoff,
	InboundEmailSource,
	StartNextRun,
} from "~/lib/inbound-email.server";
import type { IngestResult } from "~/lib/receipt-ingest.server";

/**
 * Email intake below the webhook: which address is whose, and what an email's
 * attachments turn into. Ingestion itself is stubbed — it has its own tests —
 * so these are about what this layer decides to hand it, and how its answers
 * are written down. The database is a real temporary libSQL file, since
 * idempotency and address lookup are both rows.
 */

const { ingestReceiptBytes } = vi.hoisted(() => ({
	ingestReceiptBytes: vi.fn(),
}));

vi.mock("~/lib/receipt-ingest.server", () => ({ ingestReceiptBytes }));

const directory = mkdtempSync(join(tmpdir(), "inbound-email-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type InboundModule = typeof import("~/lib/inbound-email.server");
type DbModule = typeof import("../../db");

let inbound: InboundModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const TOKEN = "abcdefghijklmnop";
const DOMAIN = "in.example.test";

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	inbound = await import("~/lib/inbound-email.server");
	({ db, schema } = await import("../../db"));

	await db
		.insert(schema.user)
		.values({ id: USER_ID, email: "one@example.com" });
	await db
		.insert(schema.inboundAddresses)
		.values({ userId: USER_ID, token: TOKEN });
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
	vi.clearAllMocks();
	await db.delete(schema.inboundEmails);
});

describe("reading the token out of a recipient address", () => {
	it("takes a bare address", () => {
		expect(
			inbound.inboundTokenFromAddress(`receipts+${TOKEN}@${DOMAIN}`, DOMAIN),
		).toBe(TOKEN);
	});

	it("takes the display-name form", () => {
		expect(
			inbound.inboundTokenFromAddress(
				`My Receipts <receipts+${TOKEN}@${DOMAIN}>`,
				DOMAIN,
			),
		).toBe(TOKEN);
	});

	it("ignores case, the way mail routing does", () => {
		expect(
			inbound.inboundTokenFromAddress(
				`RECEIPTS+${TOKEN.toUpperCase()}@IN.EXAMPLE.TEST`,
				DOMAIN,
			),
		).toBe(TOKEN);
	});

	it.each([
		["another domain", `receipts+${TOKEN}@elsewhere.test`],
		["no plus-token", `receipts@${DOMAIN}`],
		["another local part", `invoices+${TOKEN}@${DOMAIN}`],
		["a token of the wrong length", `receipts+abc@${DOMAIN}`],
		["a token outside base32", `receipts+abcdefghijklmno1@${DOMAIN}`],
		["no @ at all", "receipts"],
	])("refuses %s", (_, address) => {
		expect(inbound.inboundTokenFromAddress(address, DOMAIN)).toBeNull();
	});
});

describe("resolving the user an email is for", () => {
	it("finds the user from `received_for` when `to` names someone else", async () => {
		await expect(
			inbound.resolveInboundUser(
				["list@example.com", `receipts+${TOKEN}@${DOMAIN}`],
				DOMAIN,
			),
		).resolves.toBe(USER_ID);
	});

	it("resolves a well-formed token nobody holds to no one", async () => {
		await expect(
			inbound.resolveInboundUser(
				[`receipts+zzzzzzzzzzzzzzzz@${DOMAIN}`],
				DOMAIN,
			),
		).resolves.toBeNull();
	});
});

describe("recording an email", () => {
	const email = {
		userId: USER_ID,
		providerEmailId: "email-1",
		from: "Shop <shop@example.com>",
		subject: "Your receipt",
		receivedAt: new Date("2026-09-17T10:00:00Z"),
	};

	it("records it once, and reports a redelivery as already seen", async () => {
		await expect(inbound.recordInboundEmail(email)).resolves.toEqual(
			expect.any(String),
		);
		await expect(inbound.recordInboundEmail(email)).resolves.toBeNull();

		const rows = await db.select().from(schema.inboundEmails);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ status: "processing", results: null });
	});

	it("isn't stuck on arrival when Resend delivers it late", async () => {
		// Received long ago, only now delivered: processing only just began.
		await inbound.recordInboundEmail({
			...email,
			receivedAt: new Date(Date.now() - 60 * 60 * 1000),
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([]);
	});
});

/** Magic bytes plus filler, so each fixture has its own content hash. */
const PDF_A = Buffer.from("%PDF-1.7\nreceipt a");
const PDF_B = Buffer.from("%PDF-1.7\nreceipt b");

function attachment(
	overrides: Partial<InboundAttachment> & { downloadUrl: string },
): InboundAttachment {
	return {
		filename: "receipt.pdf",
		size: 1024,
		contentType: "application/pdf",
		contentDisposition: "attachment",
		...overrides,
	};
}

function sourceOf(
	attachments: InboundAttachment[],
	files: Record<string, Buffer>,
	text: string | null = null,
): InboundEmailSource & { download: ReturnType<typeof vi.fn> } {
	return {
		list: vi.fn(async () => attachments),
		getText: vi.fn(async () => text),
		download: vi.fn(async (url: string) => {
			const file = files[url];
			if (!file) throw new Error("Could not download the attachment (403).");
			return file;
		}),
	};
}

async function processWith(
	source: InboundEmailSource,
	startNextRun?: StartNextRun,
) {
	const inboundEmailId = await inbound.recordInboundEmail({
		userId: USER_ID,
		providerEmailId: "email-1",
		from: "Shop <shop@example.com>",
		subject: "Your receipt",
		receivedAt: new Date(),
	});
	if (!inboundEmailId) throw new Error("the email was not recorded");

	await inbound.processInboundEmail({
		inboundEmailId,
		userId: USER_ID,
		providerEmailId: "email-1",
		from: "Shop <shop@example.com>",
		subject: "Your receipt",
		source,
		startNextRun,
	});

	const [row] = await db
		.select()
		.from(schema.inboundEmails)
		.where(eq(schema.inboundEmails.id, inboundEmailId));
	return row;
}

const ok = (token: string): IngestResult => ({
	ok: true,
	token,
	needsReviewCount: 0,
});

describe("processing an email's attachments", () => {
	it("turns an attachment into a review, tagged with the email", async () => {
		ingestReceiptBytes.mockResolvedValue(ok("pending-1"));

		const row = await processWith(
			sourceOf([attachment({ downloadUrl: "a" })], { a: PDF_A }),
		);

		expect(ingestReceiptBytes).toHaveBeenCalledWith({
			userId: USER_ID,
			bytes: PDF_A,
			filename: "receipt.pdf",
			source: {
				kind: "email",
				from: "Shop <shop@example.com>",
				subject: "Your receipt",
			},
		});
		expect(row).toMatchObject({
			status: "done",
			results: {
				attachments: [
					{ filename: "receipt.pdf", ok: true, token: "pending-1" },
				],
			},
		});
	});

	it("marks an email with only inline images as having nothing to scan", async () => {
		const source = sourceOf(
			[
				attachment({
					filename: "logo.png",
					contentType: "image/png",
					contentDisposition: "inline",
					downloadUrl: "logo",
				}),
				attachment({
					filename: "invite.ics",
					contentType: "text/calendar",
					downloadUrl: "ics",
				}),
			],
			{},
		);

		const row = await processWith(source);

		expect(source.download).not.toHaveBeenCalled();
		expect(ingestReceiptBytes).not.toHaveBeenCalled();
		expect(row).toMatchObject({
			status: "failed",
			results: { attachments: [], failure: "no-attachment" },
		});
	});

	it("keeps a plain-text excerpt of an email with nothing to scan", async () => {
		const long = `Your code is 123456.\n\n   ${"x ".repeat(500)}`;
		const row = await processWith(sourceOf([], {}, long));

		const results = row.results as { preview: string };
		expect(results.preview.startsWith("Your code is 123456. x x")).toBe(true);
		expect(results.preview).not.toMatch(/\s{2}/);
		expect(results.preview.length).toBeLessThanOrEqual(601);
		expect(results.preview.endsWith("…")).toBe(true);
	});

	it("still records no-attachment when the message can't be read", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		const source = sourceOf([], {});
		source.getText = vi.fn(async () => {
			throw new Error("Resend is down");
		});

		const row = await processWith(source);

		expect(row).toMatchObject({
			status: "failed",
			results: { attachments: [], failure: "no-attachment", preview: null },
		});
	});

	it("does not read the message of an email that had attachments", async () => {
		ingestReceiptBytes.mockResolvedValue(ok("pending-1"));
		const source = sourceOf(
			[attachment({ downloadUrl: "a" })],
			{ a: PDF_A },
			"hi",
		);
		await processWith(source);
		expect(source.getText).not.toHaveBeenCalled();
	});

	it("records each attachment's own outcome when some succeed and some fail", async () => {
		ingestReceiptBytes.mockImplementation(async ({ bytes }) =>
			bytes === PDF_A
				? ok("pending-1")
				: {
						ok: false,
						status: 400,
						reason: "not-a-receipt",
						fix: "replace",
						message: "That isn't a receipt.",
					},
		);

		const row = await processWith(
			sourceOf(
				[
					attachment({ filename: "a.pdf", downloadUrl: "a" }),
					attachment({ filename: "b.pdf", downloadUrl: "b" }),
					attachment({ filename: "gone.pdf", downloadUrl: "expired" }),
					attachment({
						filename: "huge.pdf",
						size: 30 * 1024 * 1024,
						downloadUrl: "huge",
					}),
				],
				{ a: PDF_A, b: PDF_B },
			),
		);

		// One review, three that need a look: the email is only partly scanned.
		expect(row.status).toBe("partial");
		expect(row.results).toEqual({
			attachments: [
				{ index: 0, filename: "a.pdf", ok: true, token: "pending-1" },
				{
					index: 1,
					filename: "b.pdf",
					ok: false,
					reason: "not-a-receipt",
					message: "That isn't a receipt.",
				},
				{
					index: 2,
					filename: "gone.pdf",
					ok: false,
					reason: "download",
					message: "Could not download the attachment (403).",
				},
				{
					index: 3,
					filename: "huge.pdf",
					ok: false,
					reason: "too-large",
					message: expect.any(String),
				},
			],
		});
	});

	it("names an exhausted daily cap as its own failure", async () => {
		ingestReceiptBytes.mockResolvedValue({
			ok: false,
			status: 429,
			reason: "transient",
			fix: "retry",
			message: "Daily limit reached.",
		});

		const row = await processWith(
			sourceOf([attachment({ downloadUrl: "a" })], { a: PDF_A }),
		);

		expect(row).toMatchObject({
			status: "failed",
			results: {
				attachments: [{ ok: false, reason: "quota" }],
				failure: "quota",
			},
		});
	});

	it("ingests the same file attached twice only once", async () => {
		ingestReceiptBytes.mockResolvedValue(ok("pending-1"));

		const row = await processWith(
			sourceOf(
				[
					attachment({ filename: "a.pdf", downloadUrl: "a" }),
					attachment({ filename: "copy.pdf", downloadUrl: "copy" }),
				],
				{ a: PDF_A, copy: Buffer.from(PDF_A) },
			),
		);

		expect(ingestReceiptBytes).toHaveBeenCalledTimes(1);
		expect(row.results).toMatchObject({
			attachments: [
				{ filename: "a.pdf", token: "pending-1" },
				{ filename: "copy.pdf", token: "pending-1" },
			],
		});
	});

	describe("with more attachments than the limit", () => {
		function sevenAttachments() {
			const attachments = Array.from({ length: 7 }, (_, i) =>
				attachment({ filename: `${i}.pdf`, downloadUrl: `${i}` }),
			);
			const files = Object.fromEntries(
				attachments.map((_, i) => [`${i}`, Buffer.from(`%PDF-1.7\n${i}`)]),
			);
			return sourceOf(attachments, files);
		}

		it("scans the first five and records the rest as over the limit", async () => {
			ingestReceiptBytes.mockImplementation(async ({ filename }) =>
				ok(filename),
			);
			const source = sevenAttachments();

			const row = await processWith(source);

			expect(ingestReceiptBytes).toHaveBeenCalledTimes(5);
			// Past the limit means never downloaded, too.
			expect(source.download).toHaveBeenCalledTimes(5);
			expect(row.status).toBe("partial");
			expect(row.results).toMatchObject({
				attachments: [
					{ index: 0, filename: "0.pdf", ok: true },
					{ index: 1, ok: true },
					{ index: 2, ok: true },
					{ index: 3, ok: true },
					{ index: 4, ok: true },
					{ index: 5, filename: "5.pdf", ok: false, reason: "over-limit" },
					{ index: 6, filename: "6.pdf", ok: false, reason: "over-limit" },
				],
			});
		});

		it("is attachments-failed when five non-cap failures come with two over the limit", async () => {
			ingestReceiptBytes.mockResolvedValue({
				ok: false,
				status: 400,
				reason: "not-a-receipt",
				fix: "replace",
				message: "That isn't a receipt.",
			});

			const row = await processWith(sevenAttachments());

			expect(row).toMatchObject({
				status: "failed",
				results: { failure: "attachments-failed" },
			});
		});

		it("still reads as a daily-cap failure when the cap stopped all five", async () => {
			ingestReceiptBytes.mockResolvedValue({
				ok: false,
				status: 429,
				reason: "transient",
				fix: "retry",
				message: "Daily limit reached.",
			});

			const row = await processWith(sevenAttachments());

			expect(row).toMatchObject({
				status: "failed",
				results: { failure: "quota" },
			});
		});
	});

	it("marks an email partial when the daily cap held some attachments back", async () => {
		ingestReceiptBytes.mockImplementation(async ({ bytes }) =>
			bytes === PDF_A
				? ok("pending-1")
				: {
						ok: false,
						status: 429,
						reason: "transient",
						fix: "retry",
						message: "Daily limit reached.",
					},
		);

		const row = await processWith(
			sourceOf(
				[
					attachment({ filename: "a.pdf", downloadUrl: "a" }),
					attachment({ filename: "b.pdf", downloadUrl: "b" }),
				],
				{ a: PDF_A, b: PDF_B },
			),
		);

		expect(row.status).toBe("partial");
		expect(row.results).toMatchObject({
			attachments: [
				{ index: 0, ok: true },
				{ index: 1, ok: false, reason: "quota" },
			],
		});
	});

	it("leaves an email done when the only other attachment is already saved", async () => {
		ingestReceiptBytes.mockImplementation(async ({ bytes }) =>
			bytes === PDF_A
				? ok("pending-1")
				: {
						ok: false,
						status: 409,
						reason: "duplicate",
						fix: "replace",
						message: "Already saved.",
					},
		);

		const row = await processWith(
			sourceOf(
				[
					attachment({ filename: "a.pdf", downloadUrl: "a" }),
					attachment({ filename: "b.pdf", downloadUrl: "b" }),
				],
				{ a: PDF_A, b: PDF_B },
			),
		);

		expect(row.status).toBe("done");
	});

	it("takes an octet-stream part on a receipt-like extension", () => {
		expect(
			inbound.isScannableAttachment(
				attachment({
					contentType: "application/octet-stream",
					filename: "scan.PDF",
					downloadUrl: "a",
				}),
			),
		).toBe(true);
		expect(
			inbound.isScannableAttachment(
				attachment({
					contentType: "application/octet-stream",
					filename: "notes.docx",
					downloadUrl: "a",
				}),
			),
		).toBe(false);
	});

	it("marks the email failed, not stuck processing, when listing throws", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		const source: InboundEmailSource = {
			list: vi.fn(async () => {
				throw new Error("Resend is down");
			}),
			getText: vi.fn(),
			download: vi.fn(),
		};

		const row = await processWith(source);

		expect(row).toMatchObject({
			status: "failed",
			results: { attachments: [], failure: "transient" },
		});
	});
});

describe("listing failed emails for the To review list", () => {
	it("surfaces a failed row with its recorded reason", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-failed",
			userId: USER_ID,
			providerEmailId: "provider-failed",
			from: "shop@example.com",
			subject: "Your receipt",
			status: "failed",
			results: { attachments: [], failure: "no-attachment" },
		});

		const rows = await inbound.listFailedInboundEmails(USER_ID);
		expect(rows).toEqual([
			expect.objectContaining({
				id: "email-failed",
				from: "shop@example.com",
				subject: "Your receipt",
				failure: "no-attachment",
			}),
		]);
	});

	it("surfaces a partial row with its counts by reason", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-partial",
			userId: USER_ID,
			providerEmailId: "provider-partial",
			from: "shop@example.com",
			subject: "Your receipts",
			status: "partial",
			results: {
				attachments: [
					{ index: 0, filename: "0.pdf", ok: true, token: "t0" },
					{ index: 1, filename: "1.pdf", ok: true, token: "t1" },
					{
						index: 2,
						filename: "2.pdf",
						ok: false,
						reason: "quota",
						message: "x",
					},
					{
						index: 3,
						filename: "3.pdf",
						ok: false,
						reason: "duplicate",
						message: "x",
					},
					{
						index: 4,
						filename: "4.pdf",
						ok: false,
						reason: "over-limit",
						message: "x",
					},
					{
						index: 5,
						filename: "5.pdf",
						ok: false,
						reason: "over-limit",
						message: "x",
					},
				],
			},
		});

		const rows = await inbound.listFailedInboundEmails(USER_ID);
		expect(rows).toEqual([
			expect.objectContaining({
				id: "email-partial",
				failure: "partial",
				total: 6,
				scanned: 2,
				// The duplicate is already saved, so it needs nothing.
				notScanned: 3,
				reasons: { quota: 1, "over-limit": 2 },
				alreadySaved: 1,
			}),
		]);
	});

	it("reads a row recorded before attachments had an index", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-legacy",
			userId: USER_ID,
			providerEmailId: "provider-legacy",
			from: "shop@example.com",
			subject: null,
			status: "failed",
			results: {
				attachments: [
					{
						filename: "a.pdf",
						ok: false,
						reason: "not-a-receipt",
						message: "x",
					},
				],
				failure: "attachments-failed",
			},
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({
				failure: "attachments-failed",
				total: 1,
				scanned: 0,
				notScanned: 1,
				reasons: { "not-a-receipt": 1 },
			}),
		]);
	});

	it.each([
		["the daily cap", "quota", true],
		["a failed download", "download", true],
		["a failed read", "transient", true],
		["the per-email limit", "over-limit", true],
		["not a receipt", "not-a-receipt", false],
		["too large", "too-large", false],
		["an unreadable file", "unsupported", false],
	] as const)("offers a retry after %s: %s", async (_, reason, retryable) => {
		await db.insert(schema.inboundEmails).values({
			id: "email-retryable",
			userId: USER_ID,
			providerEmailId: "provider-retryable",
			from: "shop@example.com",
			subject: null,
			status: "partial",
			results: {
				attachments: [
					{ index: 0, filename: "0.pdf", ok: true, token: "t0" },
					{ index: 1, filename: "1.pdf", ok: false, reason, message: "x" },
				],
			},
		});

		const [row] = await inbound.listFailedInboundEmails(USER_ID);
		expect(row.retryable).toBe(retryable);
	});

	it("offers a retry on a stuck row, and none with nothing to scan", async () => {
		await db.insert(schema.inboundEmails).values([
			{
				id: "email-a-stuck",
				userId: USER_ID,
				providerEmailId: "provider-a-stuck",
				from: "stuck@example.com",
				subject: null,
				status: "processing",
				receivedAt: new Date(Date.now() - 15 * 60 * 1000),
			},
			{
				id: "email-b-nothing",
				userId: USER_ID,
				providerEmailId: "provider-b-nothing",
				from: "zoho@example.com",
				subject: null,
				status: "failed",
				results: { attachments: [], failure: "no-attachment" },
			},
		]);

		const rows = await inbound.listFailedInboundEmails(USER_ID);
		expect(rows.map((row) => [row.id, row.retryable])).toEqual([
			["email-a-stuck", true],
			["email-b-nothing", false],
		]);
	});

	it("gives a stuck `processing` row no counts", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-stuck-counts",
			userId: USER_ID,
			providerEmailId: "provider-stuck-counts",
			from: "stuck@example.com",
			subject: null,
			status: "processing",
			receivedAt: new Date(Date.now() - 15 * 60 * 1000),
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({
				failure: "transient",
				total: 0,
				scanned: 0,
				notScanned: 0,
				reasons: {},
			}),
		]);
	});

	it("leaves out a done row", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-done",
			userId: USER_ID,
			providerEmailId: "provider-done",
			from: "shop@example.com",
			subject: null,
			status: "done",
			results: { attachments: [] },
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([]);
	});

	it("treats a `processing` row stuck past the stale window as transient", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-stuck",
			userId: USER_ID,
			providerEmailId: "provider-stuck",
			from: "stuck@example.com",
			subject: null,
			status: "processing",
			receivedAt: new Date(Date.now() - 15 * 60 * 1000),
		});

		const rows = await inbound.listFailedInboundEmails(USER_ID);
		expect(rows).toEqual([
			expect.objectContaining({ id: "email-stuck", failure: "transient" }),
		]);
	});

	it("leaves out a `processing` row still inside the stale window", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-fresh",
			userId: USER_ID,
			providerEmailId: "provider-fresh",
			from: "fresh@example.com",
			subject: null,
			status: "processing",
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([]);
	});

	it("leaves out a dismissed row", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-dismissed",
			userId: USER_ID,
			providerEmailId: "provider-dismissed",
			from: "gone@example.com",
			subject: null,
			status: "failed",
			results: { attachments: [], failure: "no-attachment" },
			dismissedAt: new Date(),
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([]);
	});

	it("lists a `processing` row inside the stale window as still scanning", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-scanning",
			userId: USER_ID,
			providerEmailId: "provider-scanning",
			from: "shop@example.com",
			subject: "Your receipts",
			status: "processing",
			results: {
				attachments: [
					{ index: 0, filename: "0.pdf", ok: true, token: "pending-0" },
					{
						index: 1,
						filename: "1.pdf",
						ok: false,
						reason: "download",
						message: "x",
					},
					{
						index: 2,
						filename: "2.pdf",
						ok: false,
						reason: "over-limit",
						message: "x",
					},
				],
				continuation: "key",
			},
		});

		expect(await inbound.listScanningInboundEmails(USER_ID)).toEqual([
			{
				id: "email-scanning",
				from: "shop@example.com",
				subject: "Your receipts",
				receivedAt: expect.any(Date),
				total: 3,
				waiting: 1,
			},
		]);
		// Nothing to act on yet, so it isn't counted as waiting on the user.
		expect(await inbound.countFailedInboundEmails(USER_ID)).toBe(0);
	});

	it("moves a scanning row to failed once it goes stale", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-stalled",
			userId: USER_ID,
			providerEmailId: "provider-stalled",
			from: "shop@example.com",
			subject: null,
			status: "processing",
			processingStartedAt: new Date(Date.now() - 15 * 60 * 1000),
		});

		expect(await inbound.listScanningInboundEmails(USER_ID)).toEqual([]);
		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({ id: "email-stalled", failure: "transient" }),
		]);
	});

	it("counts the same rows listFailedInboundEmails returns", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-count",
			userId: USER_ID,
			providerEmailId: "provider-count",
			from: "shop@example.com",
			subject: null,
			status: "failed",
			results: { attachments: [], failure: "no-attachment" },
		});

		expect(await inbound.countFailedInboundEmails(USER_ID)).toBe(1);
	});
});

describe("dismissing a failed email", () => {
	it("hides it from a later listing", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-to-dismiss",
			userId: USER_ID,
			providerEmailId: "provider-to-dismiss",
			from: "shop@example.com",
			subject: null,
			status: "failed",
			results: { attachments: [], failure: "no-attachment" },
		});

		await inbound.dismissInboundEmail("email-to-dismiss", USER_ID);

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([]);
	});

	it("clears the message excerpt when an email is dismissed", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-with-preview",
			userId: USER_ID,
			providerEmailId: "provider-with-preview",
			from: "noreply@example.com",
			subject: "Confirm forwarding",
			status: "failed",
			results: {
				attachments: [],
				failure: "no-attachment",
				preview: "Your code is 123456.",
			},
		});

		await inbound.dismissInboundEmail("email-with-preview", USER_ID);

		const [row] = await db
			.select()
			.from(schema.inboundEmails)
			.where(eq(schema.inboundEmails.id, "email-with-preview"));
		expect(row.results).toEqual({ attachments: [], failure: "no-attachment" });
	});

	it("does nothing for another user's email", async () => {
		await db.insert(schema.inboundEmails).values({
			id: "email-not-mine",
			userId: USER_ID,
			providerEmailId: "provider-not-mine",
			from: "shop@example.com",
			subject: null,
			status: "failed",
			results: { attachments: [], failure: "no-attachment" },
		});

		await inbound.dismissInboundEmail("email-not-mine", "someone-else");

		expect(await inbound.listFailedInboundEmails(USER_ID)).toHaveLength(1);
	});

	it("dismisses the listed emails together, and only those", async () => {
		const failed = (id: string) => ({
			id,
			userId: USER_ID,
			providerEmailId: `provider-${id}`,
			from: "shop@example.com",
			subject: null,
			status: "failed" as const,
			results: { attachments: [], failure: "no-attachment" as const },
		});
		await db
			.insert(schema.inboundEmails)
			.values([failed("bulk-1"), failed("bulk-2"), failed("bulk-later")]);

		await inbound.dismissInboundEmails(["bulk-1", "bulk-2"], USER_ID);

		const left = await inbound.listFailedInboundEmails(USER_ID);
		expect(left.map((row) => row.id)).toEqual(["bulk-later"]);
	});
});

describe("retrying an email that needs attention", () => {
	const QUOTA = {
		ok: false,
		status: 429,
		reason: "transient",
		fix: "retry",
		message: "Daily limit reached.",
	} as const;

	/** `count` receipt attachments, each with its own bytes, named `<i>.pdf`. */
	function receipts(count: number) {
		const attachments = Array.from({ length: count }, (_, i) =>
			attachment({ filename: `${i}.pdf`, downloadUrl: `${i}` }),
		);
		const files = Object.fromEntries(
			attachments.map((_, i) => [`${i}`, Buffer.from(`%PDF-1.7\n${i}`)]),
		);
		return sourceOf(attachments, files);
	}

	async function insertEmail(
		values: Partial<typeof schema.inboundEmails.$inferInsert> = {},
	) {
		await db.insert(schema.inboundEmails).values({
			id: "email-retry",
			userId: USER_ID,
			providerEmailId: "provider-retry",
			from: "Shop <shop@example.com>",
			subject: "Your receipts",
			status: "failed",
			results: { attachments: [], failure: "transient" },
			...values,
		});
	}

	async function readEmail() {
		const [row] = await db
			.select()
			.from(schema.inboundEmails)
			.where(eq(schema.inboundEmails.id, "email-retry"));
		return row;
	}

	it("scans the rest of an email that was over the limit", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const source = receipts(7);
		await processWith(source);
		const [first] = await db.select().from(schema.inboundEmails);
		expect(first.status).toBe("partial");
		vi.clearAllMocks();

		await expect(
			inbound.retryInboundEmail(first.id, USER_ID, source),
		).resolves.toBe(true);

		// Only the two that were over the limit are fetched and scanned.
		expect(source.download.mock.calls.map(([url]) => url)).toEqual(["5", "6"]);
		expect(ingestReceiptBytes).toHaveBeenCalledTimes(2);
		const [row] = await db.select().from(schema.inboundEmails);
		expect(row.status).toBe("done");
		expect(row.results).toEqual({
			attachments: Array.from({ length: 7 }, (_, i) => ({
				index: i,
				filename: `${i}.pdf`,
				ok: true,
				token: `${i}.pdf`,
			})),
		});
	});

	it("scans five more at a time when many were over the limit", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const source = receipts(12);
		await processWith(source);
		const [first] = await db.select().from(schema.inboundEmails);
		vi.clearAllMocks();

		await inbound.retryInboundEmail(first.id, USER_ID, source);

		expect(ingestReceiptBytes).toHaveBeenCalledTimes(5);
		const [row] = await db.select().from(schema.inboundEmails);
		expect(row.status).toBe("partial");
		expect(
			(row.results as { attachments: { ok: boolean; reason?: string }[] })
				.attachments,
		).toEqual([
			...Array.from({ length: 10 }, () =>
				expect.objectContaining({ ok: true }),
			),
			expect.objectContaining({ index: 10, reason: "over-limit" }),
			expect.objectContaining({ index: 11, reason: "over-limit" }),
		]);
	});

	it("leaves a review and a duplicate alone, and retries only the rest", async () => {
		ingestReceiptBytes.mockResolvedValue(ok("pending-2"));
		await insertEmail({
			status: "partial",
			results: {
				attachments: [
					{ index: 0, filename: "0.pdf", ok: true, token: "pending-0" },
					{
						index: 1,
						filename: "1.pdf",
						ok: false,
						reason: "duplicate",
						message: "Already saved.",
					},
					{
						index: 2,
						filename: "2.pdf",
						ok: false,
						reason: "quota",
						message: "Daily limit reached.",
					},
				],
			},
		});
		const source = receipts(3);

		await inbound.retryInboundEmail("email-retry", USER_ID, source);

		expect(source.download.mock.calls.map(([url]) => url)).toEqual(["2"]);
		const row = await readEmail();
		expect(row.status).toBe("done");
		expect(row.results).toEqual({
			attachments: [
				{ index: 0, filename: "0.pdf", ok: true, token: "pending-0" },
				expect.objectContaining({ index: 1, reason: "duplicate" }),
				{ index: 2, filename: "2.pdf", ok: true, token: "pending-2" },
			],
		});
	});

	it("doesn't scan again what would only fail the same way", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const fail = (
			index: number,
			reason: "not-a-receipt" | "too-large" | "unsupported",
		) => ({
			index,
			filename: `${index}.pdf`,
			ok: false as const,
			reason,
			message: "x",
		});
		// Five final failures ahead of two past the limit: a retry must reach
		// the two rather than spend the five slots on verdicts already given.
		await insertEmail({
			results: {
				attachments: [
					fail(0, "not-a-receipt"),
					fail(1, "not-a-receipt"),
					fail(2, "not-a-receipt"),
					fail(3, "too-large"),
					fail(4, "unsupported"),
					{
						index: 5,
						filename: "5.pdf",
						ok: false,
						reason: "over-limit",
						message: "x",
					},
					{
						index: 6,
						filename: "6.pdf",
						ok: false,
						reason: "over-limit",
						message: "x",
					},
				],
				failure: "attachments-failed",
			},
		});
		const source = receipts(7);

		await inbound.retryInboundEmail("email-retry", USER_ID, source);

		expect(source.download.mock.calls.map(([url]) => url)).toEqual(["5", "6"]);
		const row = await readEmail();
		expect(row.status).toBe("partial");
		expect(row.results).toMatchObject({
			attachments: [
				{ index: 0, reason: "not-a-receipt" },
				{ index: 1, reason: "not-a-receipt" },
				{ index: 2, reason: "not-a-receipt" },
				{ index: 3, reason: "too-large" },
				{ index: 4, reason: "unsupported" },
				{ index: 5, ok: true },
				{ index: 6, ok: true },
			],
		});
	});

	it("reads a result recorded before indices by its position", async () => {
		ingestReceiptBytes.mockResolvedValue(ok("pending-1"));
		await insertEmail({
			status: "partial",
			results: {
				attachments: [
					{ filename: "0.pdf", ok: true, token: "pending-0" },
					{
						filename: "1.pdf",
						ok: false,
						reason: "download",
						message: "x",
					},
				],
			},
		});
		const source = receipts(2);

		await inbound.retryInboundEmail("email-retry", USER_ID, source);

		expect(source.download.mock.calls.map(([url]) => url)).toEqual(["1"]);
		expect((await readEmail()).status).toBe("done");
	});

	it("stays failed with the cap's reason while the cap still holds", async () => {
		ingestReceiptBytes.mockResolvedValue(QUOTA);
		await insertEmail({
			results: {
				attachments: [
					{
						index: 0,
						filename: "0.pdf",
						ok: false,
						reason: "quota",
						message: "x",
					},
				],
				failure: "quota",
			},
		});

		await inbound.retryInboundEmail("email-retry", USER_ID, receipts(1));

		expect(await readEmail()).toMatchObject({
			status: "failed",
			results: { failure: "quota" },
		});
	});

	it("goes back to failed, keeping earlier results, when listing fails", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		const earlier = [
			{ index: 0, filename: "0.pdf", ok: true as const, token: "pending-0" },
			{
				index: 1,
				filename: "1.pdf",
				ok: false as const,
				reason: "quota" as const,
				message: "x",
			},
		];
		await insertEmail({ status: "partial", results: { attachments: earlier } });

		await inbound.retryInboundEmail("email-retry", USER_ID, {
			list: vi.fn(async () => {
				throw new Error("Email not found");
			}),
			getText: vi.fn(),
			download: vi.fn(),
		});

		expect(await readEmail()).toMatchObject({
			status: "failed",
			results: { attachments: earlier, failure: "transient" },
		});
	});

	it("claims the email once when two retries race", async () => {
		ingestReceiptBytes.mockResolvedValue(ok("pending-0"));
		await insertEmail();
		let release: () => void = () => undefined;
		const listed = new Promise<void>((resolve) => {
			release = resolve;
		});
		const source = receipts(1);
		const list = source.list;
		source.list = vi.fn(async (id: string) => {
			await listed;
			return list(id);
		});

		const first = inbound.retryInboundEmail("email-retry", USER_ID, source);
		// Let the first claim land before the second tries.
		await vi.waitFor(() => expect(source.list).toHaveBeenCalled());
		const second = await inbound.retryInboundEmail(
			"email-retry",
			USER_ID,
			source,
		);
		release();

		expect(second).toBe(false);
		await expect(first).resolves.toBe(true);
		expect(source.list).toHaveBeenCalledTimes(1);
		expect(ingestReceiptBytes).toHaveBeenCalledTimes(1);
	});

	it("hides a retry in progress, even on an old email", async () => {
		await insertEmail({
			receivedAt: new Date(Date.now() - 60 * 60 * 1000),
			status: "processing",
			processingStartedAt: new Date(),
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([]);
		await expect(
			inbound.retryInboundEmail("email-retry", USER_ID, receipts(1)),
		).resolves.toBe(false);
	});

	it("can retry a retry that was cut off, once it goes stale", async () => {
		ingestReceiptBytes.mockResolvedValue(ok("pending-0"));
		await insertEmail({
			receivedAt: new Date(Date.now() - 60 * 60 * 1000),
			status: "processing",
			processingStartedAt: new Date(Date.now() - 15 * 60 * 1000),
		});

		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({ id: "email-retry", failure: "transient" }),
		]);
		await expect(
			inbound.retryInboundEmail("email-retry", USER_ID, receipts(1)),
		).resolves.toBe(true);
		expect((await readEmail()).status).toBe("done");
	});

	it.each([
		["a done email", { status: "done" as const }, USER_ID],
		["a dismissed email", { dismissedAt: new Date() }, USER_ID],
		["another user's email", {}, "someone-else"],
	])("does nothing for %s", async (_, values, userId) => {
		await insertEmail(values);
		const source = receipts(1);

		await expect(
			inbound.retryInboundEmail("email-retry", userId, source),
		).resolves.toBe(false);
		expect(source.list).not.toHaveBeenCalled();
	});
});

describe("scanning past the per-email limit without a Retry", () => {
	const QUOTA = {
		ok: false,
		status: 429,
		reason: "transient",
		fix: "retry",
		message: "Daily limit reached.",
	} as const;

	/** `count` receipt attachments, each with its own bytes, named `<i>.pdf`. */
	function receipts(count: number, missing: readonly string[] = []) {
		const attachments = Array.from({ length: count }, (_, i) =>
			attachment({ filename: `${i}.pdf`, downloadUrl: `${i}` }),
		);
		const files = Object.fromEntries(
			attachments
				.map((_, i) => [`${i}`, Buffer.from(`%PDF-1.7\n${i}`)] as const)
				.filter(([url]) => !missing.includes(url)),
		);
		return sourceOf(attachments, files);
	}

	/**
	 * What the continue endpoint does, run in place: claim the email with the
	 * handoff, then run it chained, handing on again the same way.
	 */
	function chainOn(source: InboundEmailSource) {
		const handoffs: InboundEmailHandoff[] = [];
		const startNextRun: StartNextRun = async (handoff) => {
			handoffs.push(handoff);
			const claimed = await inbound.claimInboundEmailContinuation(handoff);
			if (!claimed) throw new Error("nothing to claim");
			await inbound.processInboundEmail({
				inboundEmailId: handoff.inboundEmailId,
				userId: handoff.userId,
				providerEmailId: claimed.providerEmailId,
				from: claimed.from,
				subject: claimed.subject,
				source,
				previous: claimed.previous,
				chained: true,
				run: claimed.run,
				startNextRun,
			});
		};
		return { startNextRun, handoffs };
	}

	it("scans twelve attachments across three runs", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const source = receipts(12);
		const { startNextRun, handoffs } = chainOn(source);

		const row = await processWith(source, startNextRun);

		expect(handoffs).toHaveLength(2);
		expect(ingestReceiptBytes).toHaveBeenCalledTimes(12);
		// Each downloaded once: a run never fetches what an earlier one scanned.
		expect(source.download.mock.calls.map(([url]) => url)).toEqual(
			Array.from({ length: 12 }, (_, i) => `${i}`),
		);
		expect(row.status).toBe("done");
		expect(row.results).toEqual({
			attachments: Array.from({ length: 12 }, (_, i) => ({
				index: i,
				filename: `${i}.pdf`,
				ok: true,
				token: `${i}.pdf`,
			})),
		});
	});

	it("stops after a day's worth of runs, leaving the rest to a Retry", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const count = inbound.MAX_RUNS_PER_CHAIN * 5 + 3;
		const source = receipts(count);
		const { startNextRun, handoffs } = chainOn(source);

		const row = await processWith(source, startNextRun);

		expect(handoffs).toHaveLength(inbound.MAX_RUNS_PER_CHAIN - 1);
		expect(ingestReceiptBytes).toHaveBeenCalledTimes(count - 3);
		expect(row.status).toBe("partial");
		expect(row.results).not.toHaveProperty("run");
		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({
				reasons: { "over-limit": 3 },
				retryable: true,
			}),
		]);
	});

	it("keeps the email scanning while it waits for the next run", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const handoffs: InboundEmailHandoff[] = [];

		const row = await processWith(receipts(7), async (handoff) => {
			handoffs.push(handoff);
		});

		expect(row.status).toBe("processing");
		expect(row.results).toMatchObject({
			continuation: handoffs[0].key,
			run: 2,
		});
		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([]);
		expect(await inbound.listScanningInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({ id: row.id, total: 7, waiting: 2 }),
		]);
	});

	it("lets a handoff be claimed once", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const handoffs: InboundEmailHandoff[] = [];
		await processWith(receipts(7), async (handoff) => {
			handoffs.push(handoff);
		});
		const [handoff] = handoffs;

		await expect(
			inbound.claimInboundEmailContinuation(handoff),
		).resolves.toMatchObject({ providerEmailId: "email-1", run: 2 });
		await expect(
			inbound.claimInboundEmailContinuation(handoff),
		).resolves.toBeNull();
	});

	it.each([
		["another key", { key: "not-the-key" }],
		["another user", { userId: "someone-else" }],
	])("claims nothing with %s", async (_, override) => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const handoffs: InboundEmailHandoff[] = [];
		await processWith(receipts(7), async (handoff) => {
			handoffs.push(handoff);
		});

		await expect(
			inbound.claimInboundEmailContinuation({ ...handoffs[0], ...override }),
		).resolves.toBeNull();
	});

	it("stops at the daily cap, and records what was left as held back by it", async () => {
		let calls = 0;
		ingestReceiptBytes.mockImplementation(async ({ filename }) => {
			calls += 1;
			return calls <= 7 ? ok(filename) : QUOTA;
		});
		const source = receipts(12);
		const { startNextRun, handoffs } = chainOn(source);

		const row = await processWith(source, startNextRun);

		expect(handoffs).toHaveLength(1);
		// The last two were never tried: the cap had already been reached.
		expect(ingestReceiptBytes).toHaveBeenCalledTimes(10);
		expect(row.status).toBe("partial");
		expect(
			(row.results as { attachments: { reason?: string }[] }).attachments.map(
				(result) => result.reason,
			),
		).toEqual([
			...Array.from({ length: 7 }, () => undefined),
			...Array.from({ length: 5 }, () => "quota"),
		]);
		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({
				failure: "partial",
				reasons: { quota: 5 },
				retryable: true,
			}),
		]);
	});

	it("doesn't try a failed download again on the next run", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const source = receipts(7, ["1"]);
		const { startNextRun } = chainOn(source);

		const row = await processWith(source, startNextRun);

		expect(source.download.mock.calls.map(([url]) => url)).toEqual([
			"0",
			"1",
			"2",
			"3",
			"4",
			"5",
			"6",
		]);
		expect(row.status).toBe("partial");
		expect(await inbound.listFailedInboundEmails(USER_ID)).toEqual([
			expect.objectContaining({
				scanned: 6,
				reasons: { download: 1 },
				retryable: true,
			}),
		]);
	});

	it("finishes partial, for a Retry, when the next run can't be started", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));

		const row = await processWith(receipts(7), async () => {
			throw new Error("The next run wasn't started (401).");
		});

		expect(row.status).toBe("partial");
		expect(row.results).not.toHaveProperty("continuation");
		expect(row.results).toMatchObject({
			attachments: expect.arrayContaining([
				expect.objectContaining({ index: 6, reason: "over-limit" }),
			]),
		});
	});

	it("leaves the email to the next run when its start only looked like it failed", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));

		// The next run claimed the email, but its answer never came back.
		const row = await processWith(receipts(7), async (handoff) => {
			await inbound.claimInboundEmailContinuation(handoff);
			throw new Error("The operation was aborted due to timeout");
		});

		expect(row.status).toBe("processing");
		expect(row.results).not.toHaveProperty("continuation");
	});

	it("takes a stalled chain over on Retry, so its late next run claims nothing", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		await db.insert(schema.inboundEmails).values({
			id: "email-stalled-chain",
			userId: USER_ID,
			providerEmailId: "provider-stalled-chain",
			from: "Shop <shop@example.com>",
			subject: null,
			status: "processing",
			processingStartedAt: new Date(Date.now() - 15 * 60 * 1000),
			results: {
				attachments: [
					{ index: 0, filename: "0.pdf", ok: true, token: "0.pdf" },
					{
						index: 1,
						filename: "1.pdf",
						ok: false,
						reason: "over-limit",
						message: "x",
					},
				],
				continuation: "stalled-key",
				run: 4,
			},
		});

		await expect(
			inbound.retryInboundEmail("email-stalled-chain", USER_ID, receipts(2)),
		).resolves.toBe(true);

		await expect(
			inbound.claimInboundEmailContinuation({
				inboundEmailId: "email-stalled-chain",
				userId: USER_ID,
				key: "stalled-key",
			}),
		).resolves.toBeNull();
		const [row] = await db
			.select()
			.from(schema.inboundEmails)
			.where(eq(schema.inboundEmails.id, "email-stalled-chain"));
		expect(row.status).toBe("done");
		expect(ingestReceiptBytes).toHaveBeenCalledTimes(1);
	});

	it("hands a Retry's leftovers on too", async () => {
		ingestReceiptBytes.mockImplementation(async ({ filename }) => ok(filename));
		const source = receipts(12);
		await processWith(source);
		const [first] = await db.select().from(schema.inboundEmails);
		expect(first.status).toBe("partial");
		vi.clearAllMocks();
		const { startNextRun, handoffs } = chainOn(source);

		await inbound.retryInboundEmail(first.id, USER_ID, source, startNextRun);

		expect(handoffs).toHaveLength(1);
		expect(ingestReceiptBytes).toHaveBeenCalledTimes(7);
		const [row] = await db.select().from(schema.inboundEmails);
		expect(row.status).toBe("done");
	});
});

describe("previewOf", () => {
	it("returns null for empty or whitespace-only text", () => {
		expect(inbound.previewOf(" \n\t ")).toBeNull();
	});

	it("keeps short text whole, collapsed to single spaces", () => {
		expect(inbound.previewOf("Code:\n  987654\n")).toBe("Code: 987654");
	});
});
