import { beforeAll, describe, expect, it } from "vitest";

/**
 * Covers the two pure decisions in the Cloudinary layer: where a PDF's
 * previewable copy lives, and what URL a preview is delivered at. Both are
 * strings the app composes rather than reads back from an API response, so
 * nothing else would catch them going wrong until a review rendered a broken
 * image.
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
	// what decides where a receipt ends up. Every stored id in the database was
	// produced by the same `public_id` + `filename_override` pair the server
	// used to send from the action — if this set drifts, Cloudinary answers
	// with a different id and dedupe silently stops matching old receipts.
	it("signs exactly the parameter set the server upload used to send", async () => {
		const { createHash } = await import("node:crypto");

		const ticket = cloudinary.signReceiptUpload("user-1", "abc123", "jpeg");
		const { signature, api_key, ...signed } = ticket.fields;

		expect(Object.keys(signed).sort()).toEqual([
			"filename_override",
			"overwrite",
			"public_id",
			"timestamp",
		]);
		expect(signed.public_id).toBe("receipts/user-1/abc123");
		expect(signed.filename_override).toBe("receipt.jpg");
		// What makes an orphaned blob recoverable rather than a permanent
		// false duplicate: the browser may write over a file nothing
		// references. Safe because the id is the hash of the content.
		expect(signed.overwrite).toBe("true");
		// `allowed_formats` is deliberately NOT signed: a value of `heic` makes
		// Cloudinary 403 the whole request. `ingestReceiptFile` re-sniffs the
		// fetched bytes instead.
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
		const image = cloudinary.signReceiptUpload("user-1", "abc123", "heic");
		expect(image.publicId).toBe("receipts/user-1/abc123.heic");
		expect(image.url).toBe(
			"https://api.cloudinary.com/v1_1/test-cloud/image/upload",
		);

		// A PDF is an opaque blob to Cloudinary, and uploads to a different
		// endpoint than the images do.
		const pdf = cloudinary.signReceiptUpload("user-1", "abc123", "pdf");
		expect(pdf.publicId).toBe("receipts/user-1/abc123.pdf");
		expect(pdf.url).toBe(
			"https://api.cloudinary.com/v1_1/test-cloud/raw/upload",
		);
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
