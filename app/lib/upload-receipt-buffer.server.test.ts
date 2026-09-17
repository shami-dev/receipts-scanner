import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `uploadReceiptBuffer`'s own decisions — which `public_id` and
 * `resource_type` it sends Cloudinary, and that it mirrors
 * `signReceiptUpload`'s parameter set — as opposed to the pure id/URL
 * composition `cloudinary.server.test.ts` covers. A separate file, like
 * `cloudinary-delete.server.test.ts`, because `vi.mock` is file-scoped and
 * that file's tests need the real `cloudinary` package.
 */

process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";

const uploadStream = vi.fn();

vi.mock("cloudinary", () => ({
	v2: {
		config: vi.fn(),
		uploader: {
			upload_stream: (
				options: Record<string, unknown>,
				callback: (
					err: unknown,
					result: Record<string, unknown> | undefined,
				) => void,
			) => {
				uploadStream(options);
				callback(undefined, { public_id: options.public_id });
				return { write: vi.fn(), end: vi.fn() };
			},
		},
	},
}));

type CloudinaryModule = typeof import("./cloudinary.server");
let cloudinary: CloudinaryModule;

beforeEach(async () => {
	uploadStream.mockClear();
	cloudinary = await import("./cloudinary.server");
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("uploadReceiptBuffer", () => {
	it("uploads an image at its bare public_id, overwriting whatever is there", async () => {
		await cloudinary.uploadReceiptBuffer(
			"receipts/user-1/abc123",
			Buffer.from("a jpeg"),
			"jpeg",
		);

		expect(uploadStream).toHaveBeenCalledWith({
			public_id: "receipts/user-1/abc123",
			overwrite: true,
			resource_type: "image",
		});
	});

	// Cloudinary appends the extension itself for a raw upload — passing it in
	// `public_id` would double it up, so it is stripped before the call. The
	// caller's `publicId` still carries it, matching what
	// `receiptStoredPublicId` promises the file is stored at.
	it("strips the extension before uploading a PDF as a raw resource", async () => {
		await cloudinary.uploadReceiptBuffer(
			"receipts/user-1/abc123.pdf",
			Buffer.from("%PDF-1.7"),
			"pdf",
		);

		expect(uploadStream).toHaveBeenCalledWith({
			public_id: "receipts/user-1/abc123",
			overwrite: true,
			resource_type: "raw",
		});
	});
});
