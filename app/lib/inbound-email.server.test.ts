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
	AttachmentSource,
	InboundAttachment,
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
): AttachmentSource & { download: ReturnType<typeof vi.fn> } {
	return {
		list: vi.fn(async () => attachments),
		download: vi.fn(async (url: string) => {
			const file = files[url];
			if (!file) throw new Error("Could not download the attachment (403).");
			return file;
		}),
	};
}

async function processWith(source: AttachmentSource) {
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
		const source: AttachmentSource = {
			list: vi.fn(async () => {
				throw new Error("Resend is down");
			}),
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
