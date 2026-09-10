import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `deleteReceiptFile`'s branching on the destroy API's own result — as
 * opposed to the pure id/URL composition `cloudinary.server.test.ts` covers —
 * so this mocks the `cloudinary` package outright rather than hitting the
 * real API. A separate file from `cloudinary.server.test.ts` on purpose:
 * `vi.mock` is file-scoped, and that file's tests need `cloudinary.url` doing
 * its real work.
 */

process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";

// The legacy-suffix regex requires an actual SHA-256-shaped id (64 hex
// chars) — anything shorter falls through as "doesn't match", which is a
// different case entirely.
const HASH = "0123456789abcdef".repeat(4);

const destroy = vi.fn();

vi.mock("cloudinary", () => ({
	v2: {
		config: vi.fn(),
		uploader: { destroy },
	},
}));

type CloudinaryModule = typeof import("./cloudinary.server");
let cloudinary: CloudinaryModule;

beforeEach(async () => {
	destroy.mockReset();
	cloudinary = await import("./cloudinary.server");
});

// A failing assertion inside a test throws before that test's own cleanup
// runs, which would otherwise leave `console.warn` spied for every test that
// follows — restoring here runs regardless of how the test ended.
afterEach(() => {
	vi.restoreAllMocks();
});

describe("deleteReceiptFile", () => {
	it("destroys an image at its bare public_id and stops there once confirmed", async () => {
		destroy.mockResolvedValueOnce({ result: "ok" });

		await cloudinary.deleteReceiptFile(`receipts/user-1/${HASH}`);

		expect(destroy).toHaveBeenCalledTimes(1);
		expect(destroy).toHaveBeenCalledWith(`receipts/user-1/${HASH}`, {
			resource_type: "image",
			invalidate: true,
		});
	});

	it("retries a pre-migration suffixed image id on the bare hash once Cloudinary reports it missing", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		destroy
			.mockResolvedValueOnce({ result: "not found" })
			.mockResolvedValueOnce({ result: "ok" });

		await cloudinary.deleteReceiptFile(`receipts/user-1/${HASH}.heic`);

		expect(destroy).toHaveBeenNthCalledWith(1, `receipts/user-1/${HASH}.heic`, {
			resource_type: "image",
			invalidate: true,
		});
		expect(destroy).toHaveBeenNthCalledWith(2, `receipts/user-1/${HASH}`, {
			resource_type: "image",
			invalidate: true,
		});
		// The retry confirmed the delete, so there is nothing left to warn about.
		expect(warn).not.toHaveBeenCalled();
	});

	it("warns instead of throwing when the legacy retry also comes back unconfirmed", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		destroy
			.mockResolvedValueOnce({ result: "not found" })
			.mockResolvedValueOnce({ result: "not found" });

		await expect(
			cloudinary.deleteReceiptFile(`receipts/user-1/${HASH}.jpg`),
		).resolves.toBeUndefined();

		expect(destroy).toHaveBeenCalledTimes(2);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.join(" ")).toContain(`receipts/user-1/${HASH}`);
	});

	it("warns without retrying when a 'not found' id does not match the legacy suffix shape", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		destroy.mockResolvedValueOnce({ result: "not found" });

		await cloudinary.deleteReceiptFile(`receipts/user-1/${HASH}`);

		// No plausible un-suffixed id to fall back to, so exactly one attempt.
		expect(destroy).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledTimes(1);
	});

	it("warns on a result that is neither 'ok' nor 'not found', without treating it as a legacy id", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		destroy.mockResolvedValueOnce({ result: "error" });

		await cloudinary.deleteReceiptFile(`receipts/user-1/${HASH}`);

		expect(destroy).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledTimes(1);
	});

	it("destroys a PDF as a raw resource and best-effort destroys its image preview copy alongside it", async () => {
		destroy
			.mockResolvedValueOnce({ result: "ok" }) // the raw file
			.mockResolvedValueOnce({ result: "ok" }); // the preview copy

		await cloudinary.deleteReceiptFile(`receipts/user-1/${HASH}.pdf`);

		expect(destroy).toHaveBeenCalledTimes(2);
		expect(destroy).toHaveBeenNthCalledWith(1, `receipts/user-1/${HASH}.pdf`, {
			resource_type: "raw",
			invalidate: true,
		});
		expect(destroy).toHaveBeenNthCalledWith(
			2,
			`receipts/user-1/${HASH}_preview`,
			{ resource_type: "image", invalidate: true },
		);
	});

	it("does not let a failed preview-copy delete surface as a rejection", async () => {
		destroy
			.mockResolvedValueOnce({ result: "ok" }) // the raw file
			.mockRejectedValueOnce(new Error("boom")); // the preview copy

		await expect(
			cloudinary.deleteReceiptFile(`receipts/user-1/${HASH}.pdf`),
		).resolves.toBeUndefined();
	});
});
