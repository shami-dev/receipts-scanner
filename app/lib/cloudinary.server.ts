import { createHash } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { requireCloudinaryEnv } from "./env.server";

function getConfig() {
	const env = requireCloudinaryEnv();
	return {
		cloud_name: env.CLOUDINARY_CLOUD_NAME,
		api_key: env.CLOUDINARY_API_KEY,
		api_secret: env.CLOUDINARY_API_SECRET,
	};
}

function computeContentHash(data: Buffer): string {
	return createHash("sha256").update(data).digest("hex");
}

function getPublicId(userId: string, contentHash: string): string {
	return `receipts/${userId}/${contentHash}`;
}

/**
 * Cloudinary appends the file extension to public_id for raw uploads when
 * filename_override is used. We use "receipt.pdf", so the stored resource is
 * at {publicId}.pdf. Use this when checking existence.
 */
function getStoredPublicId(userId: string, contentHash: string): string {
	return `${getPublicId(userId, contentHash)}.pdf`;
}

export type UploadReceiptResult =
	| { isDuplicate: true; publicId: string }
	| { isDuplicate: false; publicId: string };

async function resourceExists(publicId: string): Promise<boolean> {
	try {
		await cloudinary.api.resource(publicId, {
			resource_type: "raw",
		});
		return true;
	} catch (r: unknown) {
		const err =
			r && typeof r === "object" && "error" in r
				? (r as { error: { http_code?: number; message?: string } }).error
				: (r as { http_code?: number; message?: string });
		const notFound =
			err?.http_code === 404 ||
			String(err?.message ?? "")
				.toLowerCase()
				.includes("not found");
		if (notFound) return false;
		throw r;
	}
}

/**
 * Returns true if a receipt with the same content (by hash) already exists in
 * Cloudinary for this user. Use this before calling OpenAI to avoid spending
 * tokens on duplicates.
 */
export async function checkReceiptDuplicate(
	data: Buffer,
	userId: string,
): Promise<boolean> {
	const config = getConfig();
	cloudinary.config(config);
	const contentHash = computeContentHash(data);
	const storedPublicId = getStoredPublicId(userId, contentHash);
	return resourceExists(storedPublicId);
}

/**
 * Uploads a receipt PDF to Cloudinary and detects duplicates by content hash.
 * Uses a deterministic public_id (receipts/{userId}/{sha256}) so the same file
 * always maps to the same resource. If the resource already exists, returns
 * isDuplicate: true and the file is not uploaded or scanned.
 */
export async function uploadReceiptPdf(
	data: Buffer,
	userId: string,
): Promise<UploadReceiptResult> {
	const config = getConfig();
	cloudinary.config(config);

	const contentHash = computeContentHash(data);
	const publicId = getPublicId(userId, contentHash);
	const storedPublicId = getStoredPublicId(userId, contentHash);

	const exists = await resourceExists(storedPublicId);
	if (exists) {
		return { isDuplicate: true, publicId: storedPublicId };
	}

	return new Promise((resolve, reject) => {
		const options = {
			public_id: publicId,
			overwrite: false,
			resource_type: "raw" as const,
			filename_override: "receipt.pdf",
		};
		const stream = cloudinary.uploader.upload_stream(
			options,
			(
				err: { message?: string; http_code?: number } | undefined,
				result: Record<string, unknown> | undefined,
			) => {
				if (err) {
					reject(err);
					return;
				}
				if (!result) {
					reject(new Error("Cloudinary upload returned no result"));
					return;
				}

				// Check if Cloudinary indicated this was already existing
				const wasExisting = result.existing === true;
				const actualPublicId = result.public_id as string;

				resolve({
					isDuplicate: wasExisting,
					publicId: actualPublicId,
				});
			},
		);
		stream.write(data);
		stream.end();
	});
}

/**
 * The `public_id` a receipt PDF has, or would have once uploaded.
 *
 * Pure and local — no Cloudinary call — because the id is derived from the
 * file's content hash. Callers use it to look up the pending review that
 * already owns this file before deciding that an existing blob is a duplicate.
 */
export function receiptPublicId(data: Buffer, userId: string): string {
	return getStoredPublicId(userId, computeContentHash(data));
}

/**
 * Deletes a receipt PDF.
 *
 * Only ever called for a blob whose pending review expired: once a receipt is
 * saved, its PDF is what makes a re-upload of the same file a duplicate, so it
 * must outlive the review.
 */
export async function deleteReceiptPdf(publicId: string): Promise<void> {
	const config = getConfig();
	cloudinary.config(config);
	await cloudinary.uploader.destroy(publicId, {
		resource_type: "raw",
		invalidate: true,
	});
}
