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

	// Cloudinary appends the extension itself for a raw upload *given one to
	// append* — passing it in `public_id` too would double it up, so it is
	// stripped from `public_id` and passed as `format` instead. Confirmed live
	// against a real account (2026-09-17) that omitting `format` here landed
	// the resource one path segment short of what `receiptStoredPublicId`
	// promises, which made every emailed PDF 404 the moment `ingestReceiptFile`
	// looked it back up — a browser's signed form upload doesn't need this
	// because it sends a real filename Cloudinary infers the extension from;
	// a bare `Buffer` streamed through the Node SDK carries none.
	it("strips the extension from public_id and passes it as format for a PDF", async () => {
		await cloudinary.uploadReceiptBuffer(
			"receipts/user-1/abc123.pdf",
			Buffer.from("%PDF-1.7"),
			"pdf",
		);

		expect(uploadStream).toHaveBeenCalledWith({
			public_id: "receipts/user-1/abc123",
			overwrite: true,
			resource_type: "raw",
			format: "pdf",
		});
	});
});
