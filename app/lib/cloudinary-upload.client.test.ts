import { afterEach, describe, expect, it, vi } from "vitest";
import {
	preflightReceipt,
	uploadErrorMessage,
	uploadToCloudinary,
} from "./cloudinary-upload.client";
import type { ReceiptUploadTicket } from "./receipt-upload-schema";

/**
 * The browser's half of the upload. The one behaviour worth pinning here is
 * what happens when Cloudinary refuses the file: the reason it gives is the
 * only thing that says *why* (a rejected format, a stale ticket, a
 * misconfigured key), and a bare "try again" used to drop it on the floor.
 */

const ticket: ReceiptUploadTicket = {
	url: "https://api.cloudinary.com/v1_1/test-cloud/image/upload",
	fields: { public_id: "receipts/u/abc", api_key: "k", signature: "s" },
	publicId: "receipts/u/abc.heic",
};

const file = new File([new Uint8Array([1, 2, 3])], "receipt.heic", {
	type: "image/heic",
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("uploadToCloudinary", () => {
	it("logs the provider's own reason and throws a plain-language message", async () => {
		const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(
				JSON.stringify({
					error: {
						message:
							"Upload preset must be specified when using unsigned upload",
					},
				}),
				{ status: 403 },
			),
		);

		await expect(uploadToCloudinary(file, ticket)).rejects.toThrow(
			/[Cc]ouldn't upload this file/,
		);
		expect(err).toHaveBeenCalledWith(
			expect.stringContaining("403"),
			"Upload preset must be specified when using unsigned upload",
		);
	});

	it("still throws the plain-language message when the body is not JSON", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response("not json", { status: 500 }),
		);

		await expect(uploadToCloudinary(file, ticket)).rejects.toThrow(
			/[Cc]ouldn't upload this file/,
		);
	});

	it("returns the ticket's public id when the stored id matches", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ public_id: "receipts/u/abc.heic" }), {
				status: 200,
			}),
		);

		await expect(uploadToCloudinary(file, ticket)).resolves.toBe(
			"receipts/u/abc.heic",
		);
	});

	it("rejects when Cloudinary stored the file somewhere unexpected", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ public_id: "receipts/u/elsewhere.heic" }), {
				status: 200,
			}),
		);

		await expect(uploadToCloudinary(file, ticket)).rejects.toThrow(
			/unexpected place/,
		);
	});
});

describe("uploadErrorMessage", () => {
	const fallback = "Couldn't do that. Try again.";

	it.each([
		["checking", () => preflightReceipt("a".repeat(64), "jpeg")],
		["uploading", () => uploadToCloudinary(file, ticket)],
	])("replaces the browser's words when %s loses the connection", async (_, run) => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		vi.spyOn(globalThis, "fetch").mockRejectedValue(
			new TypeError("Load failed"),
		);

		const error = await run().catch((err: unknown) => err);

		expect(uploadErrorMessage(error, fallback)).toBe(fallback);
		expect(console.error).toHaveBeenCalledWith("TypeError: Load failed");
	});

	it("keeps a sentence the upload worded itself", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response("{}", { status: 400 }),
		);

		const error = await uploadToCloudinary(file, ticket).catch(
			(err: unknown) => err,
		);

		expect(uploadErrorMessage(error, fallback)).toBe(
			"Couldn't upload this file. Try again, or choose a different file.",
		);
	});
});

describe("a refused check", () => {
	const generic = "Couldn't check this receipt. Try again.";

	async function rowMessage(body: string, status: number) {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(body, { status }),
		);
		const error = await preflightReceipt("a".repeat(64), "jpeg").catch(
			(err: unknown) => err,
		);
		return uploadErrorMessage(error, "fallback");
	}

	it.each([
		[
			429,
			"You've reached today's limit for checking receipts. Try again in 3 hours.",
		],
		[401, "Couldn't check this receipt. Sign in again."],
	])("shows the server's sentence for a %i", async (status, sentence) => {
		await expect(
			rowMessage(JSON.stringify({ error: sentence }), status),
		).resolves.toBe(sentence);
	});

	it.each([
		"{}",
		'{"error":""}',
		'{"error":{"code":"x"}}',
	])("is generic when %s has no sentence", async (body) => {
		await expect(rowMessage(body, 500)).resolves.toBe(generic);
	});

	it("is generic when the reply isn't JSON", async () => {
		await expect(rowMessage("<html>Bad gateway</html>", 502)).resolves.toBe(
			generic,
		);
	});
});
