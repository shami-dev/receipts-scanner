import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	calls: [] as string[],
	listPendingReceiptsByPublicId: vi.fn(),
	readScanLog: vi.fn(),
	openTickets: vi.fn(),
}));

vi.mock("~/lib/pending-receipt.server", () => ({
	listPendingReceiptsByPublicId: mocks.listPendingReceiptsByPublicId,
	listPendingReceipts: async () => ["waiting"],
}));
vi.mock("~/lib/review-opening.server", () => ({
	openTickets: mocks.openTickets,
}));
vi.mock("~/lib/scan-log.server", () => ({ readScanLog: mocks.readScanLog }));
vi.mock("~/lib/require-user.server", () => ({
	requireUser: async () => ({ id: "user-1" }),
}));

const { loader } = await import("./resources.scan-progress");

type LoaderArgs = Parameters<typeof loader>[0];

function load(hashes: string[]) {
	const query = new URLSearchParams(hashes.map((hash) => ["hash", hash]));
	const request = new Request(
		`http://localhost/resources/scan-progress?${query}`,
	);
	// Only `request` is read.
	return loader({ request } as Partial<LoaderArgs> as LoaderArgs);
}

const hash = (digit: string) => digit.repeat(64);

describe("scan progress", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.calls.length = 0;
		mocks.readScanLog.mockImplementation(async () => {
			mocks.calls.push("log");
			return {
				running: [hash("b"), hash("f")],
				failed: [{ hash: hash("c") }, { hash: hash("e") }],
			};
		});
		mocks.listPendingReceiptsByPublicId.mockImplementation(async () => {
			mocks.calls.push("reviews");
			return [
				{ token: "token-1", publicId: `receipts/user-1/${hash("a")}.pdf` },
			];
		});
		mocks.openTickets.mockResolvedValue([
			{ token: "token-0" },
			{ token: "token-1" },
		]);
	});

	it("tells how each file asked about is doing, and no others", async () => {
		const response = await load(["a", "b", "c", "d"].map(hash));
		expect(response.data).toEqual({
			read: [{ hash: hash("a"), ticket: { token: "token-1" } }],
			running: [hash("b")],
			failed: [{ hash: hash("c") }],
		});
	});

	it("looks a file up as a photo and as a PDF, among the user's own", async () => {
		await load([hash("a")]);
		expect(mocks.listPendingReceiptsByPublicId).toHaveBeenCalledWith("user-1", [
			`receipts/user-1/${hash("a")}`,
			`receipts/user-1/${hash("a")}.pdf`,
		]);
	});

	it("asks what is over before what was read, so nothing falls between", async () => {
		await load([hash("a")]);
		expect(mocks.calls).toEqual(["log", "reviews"]);
	});

	it.each([
		["no files", []],
		["too many files", Array.from({ length: 21 }, () => hash("a"))],
		["something that isn't a hash", ["../user-2/x"]],
	])("refuses %s", async (_case, hashes) => {
		const response = await load(hashes);
		expect(response.init?.status).toBe(400);
		expect(mocks.readScanLog).not.toHaveBeenCalled();
	});
});
