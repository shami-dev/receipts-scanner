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
