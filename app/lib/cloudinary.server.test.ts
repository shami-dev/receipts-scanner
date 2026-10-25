import { beforeAll, describe, expect, it } from "vitest";

/**
 * Covers the pure decisions in the Cloudinary layer — where a PDF's previewable
 * copy lives, what URL a preview is delivered at, and what the signed upload
 * ticket carries.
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
		// Not plain `q_auto`: that content-aware analysis, combined with a
		// resize, 400s with "Cannot read grid descriptor" on a "grid" (tiled)
		// HEIC — the layout recent iPhones write. `auto:good` still compresses
		// adaptively without tripping it (verified against a real grid HEIC).
		expect(url).toContain("q_auto:good");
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

describe("storedReceiptPreviewUrl", () => {
	// A saved receipt only has its original's id. For a PDF that is the raw
	// resource; an image URL built from it (`abc123.pdf.jpg`) names nothing.
	it("points a PDF at its image-type preview copy", () => {
		const url = cloudinary.storedReceiptPreviewUrl(
			"receipts/user-1/abc123.pdf",
			"pdf",
		);

		expect(url).toBe(
			cloudinary.receiptPreviewUrl("receipts/user-1/abc123_preview", "pdf"),
		);
		expect(url).not.toContain(".pdf");
	});

	it("leaves an image on its stored id", () => {
		expect(
			cloudinary.storedReceiptPreviewUrl("receipts/user-1/abc123", "jpeg"),
		).toBe(cloudinary.receiptPreviewUrl("receipts/user-1/abc123", "jpeg"));
	});
});

describe("receiptThumbnailUrl", () => {
	it("crops a stored image to a small square, at the same safe quality as the preview", () => {
		const url = cloudinary.receiptThumbnailUrl(
			"receipts/user-1/abc123",
			"heic",
		);

		expect(url).toContain("w_160");
		expect(url).toContain("h_160");
		expect(url).toContain("c_fill");
		// Same resized-transform vulnerability as `receiptPreviewUrl` — a
		// crop/resize combined with plain `q_auto` 400s on a grid HEIC.
		expect(url).toContain("q_auto:good");
		expect(url).toContain("f_auto");
	});

	it("points a PDF at its image-type preview copy", () => {
		const url = cloudinary.receiptThumbnailUrl(
			"receipts/user-1/abc123.pdf",
			"pdf",
		);

		expect(url).toContain("receipts/user-1/abc123_preview");
		expect(url).toContain("pg_1");
		expect(url).toContain("dn_300");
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

describe("receiptOriginalUrl", () => {
	// A bare CDN URL makes Cloudinary decode the image, and a tiled iPhone HEIC
	// fails that with a 400; an extension converts unless it matches. The
	// download API with no format hands back the stored bytes as they are.
	it("reads an image through the signed download API, with no format", () => {
		const url = new URL(cloudinary.receiptOriginalUrl("receipts/u/h"));

		expect(`${url.origin}${url.pathname}`).toBe(
			"https://api.cloudinary.com/v1_1/test-cloud/image/download",
		);
		expect(url.searchParams.get("public_id")).toBe("receipts/u/h");
		expect(url.searchParams.get("type")).toBe("upload");
		expect(url.searchParams.has("format")).toBe(false);
		expect(url.searchParams.get("signature")).toBeTruthy();
	});

	it("leaves a raw PDF on its delivery URL, as stored", () => {
		const url = cloudinary.receiptOriginalUrl("receipts/u/h.pdf");

		expect(url).toBe(
			"https://res.cloudinary.com/test-cloud/raw/upload/v1/receipts/u/h.pdf",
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
