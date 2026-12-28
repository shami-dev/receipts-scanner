import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Listing and deleting one user's files, against a stand-in for the storage
 * account that holds real state, so "nothing of theirs is left and nobody
 * else's is gone" is what gets checked.
 */

process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";

type StoredFile = { resource_type: string; public_id: string };
type ListOptions = {
	type: string;
	resource_type: string;
	prefix: string;
	max_results: number;
	next_cursor?: string;
};

const storage = vi.hoisted(() => ({
	files: [] as { resource_type: string; public_id: string }[],
	/** What the listing shows, when it lags behind `files`. */
	listed: null as { resource_type: string; public_id: string }[] | null,
	destroy: vi.fn(),
}));

vi.mock("cloudinary", () => ({
	v2: {
		config: vi.fn(),
		api: {
			resources: vi.fn(async (options: ListOptions) => {
				const matches = (storage.listed ?? storage.files).filter(
					(file) =>
						file.resource_type === options.resource_type &&
						file.public_id.startsWith(options.prefix),
				);
				const start = Number(options.next_cursor ?? 0);
				const end = start + options.max_results;
				return {
					resources: matches.slice(start, end),
					next_cursor: end < matches.length ? String(end) : undefined,
				};
			}),
		},
		uploader: { destroy: storage.destroy },
	},
}));

const { deleteUserFiles, listUserFiles } = await import("./cloudinary.server");

const file = (resource_type: string, public_id: string): StoredFile => ({
	resource_type,
	public_id,
});

const MINE = [
	file("image", "receipts/user-1/photo"),
	file("raw", "receipts/user-1/bill.pdf"),
	file("image", "receipts/user-1/bill_preview"),
];
const THEIRS = [
	file("image", "receipts/user-10/photo"),
	file("raw", "receipts/user-10/bill.pdf"),
	file("image", "receipts/user-2/photo"),
];

beforeEach(() => {
	storage.files = [...MINE, ...THEIRS];
	storage.listed = null;
	storage.destroy.mockReset().mockImplementation(async (publicId, options) => {
		const before = storage.files.length;
		storage.files = storage.files.filter(
			(stored) =>
				stored.public_id !== publicId ||
				stored.resource_type !== options.resource_type,
		);
		return { result: storage.files.length < before ? "ok" : "not found" };
	});
});

describe("deleteUserFiles", () => {
	it("deletes photos, PDFs and their previews, and nobody else's", async () => {
		await expect(deleteUserFiles("user-1")).resolves.toBe(3);
		expect(storage.files).toEqual(THEIRS);
	});

	it("clears the delivery cache for each file", async () => {
		await deleteUserFiles("user-1");
		for (const [, options] of storage.destroy.mock.calls) {
			expect(options).toMatchObject({ invalidate: true });
		}
	});

	it("goes past one page of files", async () => {
		storage.files = Array.from({ length: 1203 }, (_, i) =>
			file("image", `receipts/user-1/${i}`),
		);
		await expect(deleteUserFiles("user-1")).resolves.toBe(1203);
		expect(storage.files).toEqual([]);
	});

	it("stops when the listing still shows files that are gone", async () => {
		storage.listed = [...MINE];
		await expect(deleteUserFiles("user-1")).resolves.toBe(3);
		expect(storage.files).toEqual(THEIRS);
	});

	it("throws when a file isn't confirmed deleted", async () => {
		storage.destroy.mockResolvedValue({ result: "error" });
		await expect(deleteUserFiles("user-1")).rejects.toThrow(
			"Couldn't delete a stored file",
		);
	});

	it.each(["", "../user-2", "user-1/"])("refuses the id %j", async (id) => {
		await expect(deleteUserFiles(id)).rejects.toThrow("Not a user id");
		expect(storage.destroy).not.toHaveBeenCalled();
	});
});

describe("listUserFiles", () => {
	it("lists every page of this user's files only", async () => {
		expect((await listUserFiles("user-1")).sort()).toEqual(
			MINE.map(({ public_id }) => public_id).sort(),
		);
		storage.files = Array.from({ length: 700 }, (_, i) =>
			file("raw", `receipts/user-1/${i}.pdf`),
		);
		await expect(listUserFiles("user-1")).resolves.toHaveLength(700);
	});
});
