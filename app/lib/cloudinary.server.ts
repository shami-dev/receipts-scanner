import { createHash } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";

const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME;
const API_KEY = process.env.CLOUDINARY_API_KEY;
const API_SECRET = process.env.CLOUDINARY_API_SECRET;

function getConfig() {
	if (!CLOUD_NAME || !API_KEY || !API_SECRET) {
		throw new Error(
			"Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in your environment.",
		);
	}
	return { cloud_name: CLOUD_NAME, api_key: API_KEY, api_secret: API_SECRET };
}

function computeContentHash(data: Buffer): string {
	return createHash("sha256").update(data).digest("hex");
}

function getPublicId(userId: string, contentHash: string): string {
	return `receipts/${userId}/${contentHash}`;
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

	const exists = await resourceExists(publicId);
	if (exists) {
		return { isDuplicate: true, publicId };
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
