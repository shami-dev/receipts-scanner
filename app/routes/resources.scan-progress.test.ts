import { beforeEach, describe, expect, it, vi } from "vitest";

const { listPendingReceiptIdsByPublicId } = vi.hoisted(() => ({
	listPendingReceiptIdsByPublicId: vi.fn(
		async (_userId: string, _publicIds: readonly string[]) => ["token-1"],
	),
}));

vi.mock("~/lib/pending-receipt.server", () => ({
	listPendingReceiptIdsByPublicId,
}));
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
	beforeEach(() => listPendingReceiptIdsByPublicId.mockClear());

	it("looks a file up as a photo and as a PDF, among the user's own", async () => {
		const response = await load([hash("a")]);
		expect(response.data).toEqual({ tokens: ["token-1"] });
		expect(listPendingReceiptIdsByPublicId).toHaveBeenCalledWith("user-1", [
			`receipts/user-1/${hash("a")}`,
			`receipts/user-1/${hash("a")}.pdf`,
		]);
	});

	it.each([
		["no files", []],
		["more files than a batch holds", [..."123456"].map(hash)],
		["something that isn't a hash", ["../user-2/x"]],
	])("refuses %s", async (_case, hashes) => {
		const response = await load(hashes);
		expect(response.init?.status).toBe(400);
		expect(listPendingReceiptIdsByPublicId).not.toHaveBeenCalled();
	});
});
