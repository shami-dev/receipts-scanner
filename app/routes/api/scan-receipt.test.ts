import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	getSession: vi.fn(),
	consumeDailyQuota: vi.fn(),
	ingestReceiptFile: vi.fn(),
	noteScanStarted: vi.fn(),
	noteScanEnded: vi.fn(async () => undefined),
	forgetFailedScan: vi.fn(async () => undefined),
	background: [] as Promise<unknown>[],
}));

vi.mock("@vercel/functions", () => ({
	waitUntil: (work: Promise<unknown>) => mocks.background.push(work),
}));
vi.mock("~/lib/auth.server", () => ({
	auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("~/lib/rate-limit.server", () => ({
	consumeDailyQuota: mocks.consumeDailyQuota,
	dailyLimitMessage: () => "No scans left today.",
}));
vi.mock("~/lib/receipt-ingest.server", () => ({
	ingestReceiptFile: mocks.ingestReceiptFile,
}));
vi.mock("~/lib/scan-log.server", () => ({
	noteScanStarted: mocks.noteScanStarted,
	noteScanEnded: mocks.noteScanEnded,
	forgetFailedScan: mocks.forgetFailedScan,
}));

const { action } = await import("./scan-receipt");

const HASH = "a".repeat(64);
const FILE = { hash: HASH, fileType: "jpeg", filename: "receipt.jpg" };

function send(
	body: unknown,
	{ method = "POST", contentType = "application/json" } = {},
) {
	const request = new Request("http://localhost/api/scan-receipt", {
		method,
		headers: { "Content-Type": contentType },
		body: JSON.stringify(body),
	});
	type ActionArgs = Parameters<typeof action>[0];
	// Only `request` is read.
	return action({ request } as Partial<ActionArgs> as ActionArgs);
}

describe("starting a scan", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.background.length = 0;
		mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
		mocks.noteScanStarted.mockResolvedValue(true);
		mocks.consumeDailyQuota.mockResolvedValue({ allowed: true, remaining: 41 });
		mocks.ingestReceiptFile.mockResolvedValue({ ok: true, token: "t" });
	});

	it("answers before the photo is read, and charges one scan", async () => {
		let finish: (result: unknown) => void = () => undefined;
		mocks.ingestReceiptFile.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		const response = await send(FILE);
		expect(await response.json()).toEqual({ started: true, scansLeft: 41 });
		expect(mocks.consumeDailyQuota).toHaveBeenCalledExactlyOnceWith(
			"user-1",
			"receipt_upload",
		);
		expect(mocks.noteScanEnded).not.toHaveBeenCalled();

		finish({ ok: true, token: "t" });
		await Promise.all(mocks.background);
		expect(mocks.noteScanEnded).toHaveBeenCalledExactlyOnceWith("user-1", HASH);
	});

	it("neither reads nor charges a photo twice", async () => {
		mocks.noteScanStarted.mockResolvedValue(false);
		expect(await (await send(FILE)).json()).toEqual({ started: true });
		expect(mocks.consumeDailyQuota).not.toHaveBeenCalled();
		expect(mocks.background).toEqual([]);
	});

	it("says so when no scans are left, and reads nothing", async () => {
		mocks.consumeDailyQuota.mockResolvedValue({ allowed: false });
		const response = await send(FILE);
		expect(response.status).toBe(429);
		expect(await response.json()).toMatchObject({ noneLeft: true });
		expect(mocks.noteScanEnded).toHaveBeenCalledWith("user-1", HASH);
		expect(mocks.background).toEqual([]);
	});

	it("notes why a photo couldn't be read", async () => {
		const verdict = {
			message: "Not a receipt.",
			reason: "not-a-receipt",
			fix: "replace",
		};
		mocks.ingestReceiptFile.mockResolvedValue({ ok: false, ...verdict });
		await send(FILE);
		await Promise.all(mocks.background);
		expect(mocks.noteScanEnded).toHaveBeenCalledWith("user-1", HASH, {
			filename: "receipt.jpg",
			...verdict,
		});
	});

	it("notes a scan that broke off as one to try again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		mocks.ingestReceiptFile.mockRejectedValue(new Error("down"));
		await send(FILE);
		await Promise.all(mocks.background);
		expect(mocks.noteScanEnded).toHaveBeenCalledWith(
			"user-1",
			HASH,
			expect.objectContaining({ reason: "transient", fix: "retry" }),
		);
	});

	it("lets the photo be sent again when it couldn't be started", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		mocks.consumeDailyQuota.mockRejectedValue(new Error("down"));
		expect((await send(FILE)).status).toBe(500);
		expect(mocks.noteScanEnded).toHaveBeenCalledWith("user-1", HASH);
	});

	it("needs a session", async () => {
		mocks.getSession.mockResolvedValue(null);
		expect((await send(FILE)).status).toBe(401);
		expect(mocks.noteScanStarted).not.toHaveBeenCalled();
	});

	it.each([
		[
			"what a form on another site can send",
			FILE,
			{ contentType: "text/plain;x=application/json" },
		],
		["a file that isn't named by a hash", { ...FILE, hash: "../x" }, {}],
		["another method", FILE, { method: "PUT" }],
	])("refuses %s", async (_case, body, options) => {
		expect((await send(body, options)).status).toBe(400);
		expect(mocks.noteScanStarted).not.toHaveBeenCalled();
	});

	it("forgets a photo that couldn't be read", async () => {
		expect((await send({ hash: HASH }, { method: "DELETE" })).status).toBe(200);
		expect(mocks.forgetFailedScan).toHaveBeenCalledWith("user-1", HASH);
	});
});
