import { v2 as cloudinarySdk } from "cloudinary";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Covers the pure decisions in the Cloudinary layer — where a PDF's previewable
 * copy lives, what URL a preview is delivered at, what the signed upload ticket
 * carries — plus `receiptPhash`, whose one Admin API call is stubbed.
 */

// Set before the module is imported: `env.server` validates the Cloudinary
// keys at module scope, and `cloudinary.url` needs a cloud name to build with.
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";

type CloudinaryModule = typeof import("./cloudinary.server");
let cloudinary: CloudinaryModule;

beforeAll(async () => {
	cloudinary = await import("./cloudinary.server");
});

describe("pdfPreviewPublicId", () => {
	it("derives the image copy's id from the stored raw id", () => {
		expect(cloudinary.pdfPreviewPublicId("receipts/user-1/abc123.pdf")).toBe(
			"receipts/user-1/abc123_preview",
		);
	});

	// The hash is hex, so no id ends in `.pdf` by accident — but the suffix is
	// what `deleteReceiptFile` recomputes to reclaim the copy, so it must be a
	// function of the raw id alone.
	it("is stable and idempotent for an id that has no extension", () => {
		expect(cloudinary.pdfPreviewPublicId("receipts/user-1/abc123")).toBe(
			"receipts/user-1/abc123_preview",
		);
	});
});

describe("receiptPreviewUrl", () => {
	it("delivers an image at screen size, in whatever format the browser takes", () => {
		const url = cloudinary.receiptPreviewUrl(
			"receipts/user-1/abc123.jpg",
			"jpeg",
		);

		expect(url).toContain(
			"https://res.cloudinary.com/test-cloud/image/upload/",
		);
		expect(url).toContain("c_limit");
		expect(url).toContain("w_1200");
		expect(url).toContain("q_auto");
		// HEIC is the reason this is not `f_jpg`: no browser decodes it, and
		// `f_auto` also lets a modern one take webp instead.
		expect(url).toContain("f_auto");
		expect(url).toContain("receipts/user-1/abc123.jpg");
		// Stored in a column and rendered in an `<img>` — no SDK analytics
		// parameter riding along.
		expect(url).not.toContain("?_a=");
	});

	it("renders a PDF's first page as a JPEG, at a density thermal print survives", () => {
		const url = cloudinary.receiptPreviewUrl(
			"receipts/user-1/abc123_preview",
			"pdf",
		);

		expect(url).toContain("pg_1");
		expect(url).toContain("dn_300");
		expect(url).toContain("w_1200");
		// A PDF has no browser-renderable form until one is named, and the
		// public id carries no extension to name it.
		expect(url).toContain("receipts/user-1/abc123_preview.jpg");
	});

	it("converts a HEIC original, which no browser can decode", () => {
		const url = cloudinary.receiptPreviewUrl(
			"receipts/user-1/abc123.heic",
			"heic",
		);

		expect(url).toContain("f_auto");
		expect(url).toContain("receipts/user-1/abc123.heic");
	});
});

describe("signReceiptUpload", () => {
	// The browser posts the file to Cloudinary itself now, so the ticket is
	// what decides where a receipt ends up. `public_id` is the only signed
	// field that names the file, and it is bare — Cloudinary stores an image at
	// exactly that id.
	it("signs exactly the parameter set the browser upload sends", async () => {
		const { createHash } = await import("node:crypto");

		const ticket = cloudinary.signReceiptUpload("user-1", "abc123", "jpeg");
		const { signature, api_key, ...signed } = ticket.fields;

		expect(Object.keys(signed).sort()).toEqual([
			"overwrite",
			"public_id",
			"timestamp",
		]);
		expect(signed.public_id).toBe("receipts/user-1/abc123");
		// What makes an orphaned blob recoverable rather than a permanent
		// false duplicate: the browser may write over a file nothing
		// references. Safe because the id is the hash of the content.
		expect(signed.overwrite).toBe("true");
		// `filename_override` and `allowed_formats` are deliberately NOT signed:
		// the first never appended the extension it claimed to, and an
		// `allowed_formats` of `heic` makes Cloudinary 403 the whole request.
		expect(signed).not.toHaveProperty("filename_override");
		expect(signed).not.toHaveProperty("allowed_formats");
		expect(api_key).toBe("test-key");

		const toSign = Object.keys(signed)
			.sort()
			.map((key) => `${key}=${signed[key]}`)
			.join("&");
		expect(signature).toBe(
			createHash("sha1").update(`${toSign}test-secret`).digest("hex"),
		);
	});

	it("names the id the file must land at, and the endpoint for its type", () => {
		// An image is stored at the bare id — Cloudinary does not append the
		// format, and the Admin API 404s a suffixed image id.
		const image = cloudinary.signReceiptUpload("user-1", "abc123", "heic");
		expect(image.publicId).toBe("receipts/user-1/abc123");
		expect(image.url).toBe(
			"https://api.cloudinary.com/v1_1/test-cloud/image/upload",
		);

		// A PDF is an opaque `raw` blob to Cloudinary — it keeps the `.pdf` in
		// the stored id and uploads to a different endpoint.
		const pdf = cloudinary.signReceiptUpload("user-1", "abc123", "pdf");
		expect(pdf.publicId).toBe("receipts/user-1/abc123.pdf");
		expect(pdf.url).toBe(
			"https://api.cloudinary.com/v1_1/test-cloud/raw/upload",
		);
	});

	it("keeps the resource-type extension only for a raw (PDF) id", () => {
		expect(cloudinary.receiptStoredPublicId("u", "h", "jpeg")).toBe(
			"receipts/u/h",
		);
		expect(cloudinary.receiptStoredPublicId("u", "h", "png")).toBe(
			"receipts/u/h",
		);
		expect(cloudinary.receiptStoredPublicId("u", "h", "heic")).toBe(
			"receipts/u/h",
		);
		expect(cloudinary.receiptStoredPublicId("u", "h", "pdf")).toBe(
			"receipts/u/h.pdf",
		);
	});
});

describe("receiptPhash", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	// A `raw` PDF id is answered without a network call — Cloudinary computes
	// no perceptual hash for raw resources, so there is nothing to fetch.
	it("returns undefined for a PDF without calling Cloudinary", async () => {
		const spy = vi.spyOn(cloudinarySdk.api, "resource");

		await expect(
			cloudinary.receiptPhash("receipts/user-1/abc123.pdf"),
		).resolves.toBeUndefined();
		expect(spy).not.toHaveBeenCalled();
	});

	it("returns the hex hash the Admin API reports for an image", async () => {
		vi.spyOn(cloudinarySdk.api, "resource").mockResolvedValue({
			phash: "c9215e71b8ef11e1",
		} as never);

		await expect(
			cloudinary.receiptPhash("receipts/user-1/abc123"),
		).resolves.toBe("c9215e71b8ef11e1");
	});

	// The Admin API omits `phash` for an image that has none rather than
	// erroring, so the response shape — not just a thrown call — has to be
	// guarded.
	it("returns undefined when the response carries no usable hash", async () => {
		const spy = vi
			.spyOn(cloudinarySdk.api, "resource")
			.mockResolvedValue({} as never);

		await expect(
			cloudinary.receiptPhash("receipts/user-1/abc123"),
		).resolves.toBeUndefined();

		spy.mockResolvedValue({ phash: "" } as never);
		await expect(
			cloudinary.receiptPhash("receipts/user-1/abc123"),
		).resolves.toBeUndefined();
	});

	it("swallows an Admin API failure rather than failing the ingest", async () => {
		vi.spyOn(cloudinarySdk.api, "resource").mockRejectedValue(
			new Error("rate limited"),
		);

		await expect(
			cloudinary.receiptPhash("receipts/user-1/abc123"),
		).resolves.toBeUndefined();
	});
});

describe("receiptJpegUrl", () => {
	// This replaces the eager `{ format: "jpg" }` the HEIC upload used to
	// request: an eager entry would have to be part of the signed parameters
	// the browser carries, and Cloudinary derives on first request anyway.
	it("delivers a HEIC as full-size JPEG for the model to read", () => {
		const url = cloudinary.receiptJpegUrl("receipts/user-1/abc123.heic");

		expect(url).toContain(
			"https://res.cloudinary.com/test-cloud/image/upload/",
		);
		expect(url).toContain("f_jpg");
		expect(url).toContain("receipts/user-1/abc123.heic");
		// Full size on purpose: `detail: "original"` in the extraction depends
		// on this copy's resolution, so it is not the review's preview.
		expect(url).not.toContain("w_1200");
		expect(url).not.toContain("?_a=");
	});
});
