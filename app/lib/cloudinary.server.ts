import { createHash } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { requireCloudinaryEnv } from "./env.server";
import {
	type DetectableFileType,
	EXTENSION_BY_TYPE,
	RESOURCE_TYPE_BY_TYPE,
} from "./file-type";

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
 * Cloudinary appends the file extension to public_id for uploads when
 * filename_override is used. The extension reflects the detected format
 * (`.pdf`, `.jpg`, `.png`, `.heic`), so the stored resource is at
 * {publicId}.{extension}. Use this when checking existence.
 */
function getStoredPublicId(
	userId: string,
	contentHash: string,
	fileType: DetectableFileType,
): string {
	return `${getPublicId(userId, contentHash)}.${EXTENSION_BY_TYPE[fileType]}`;
}

/**
 * Cloudinary resource type for a stored public_id, inferred from its
 * extension. Used by callers (like the pending-receipt expiry sweep) that
 * only have the public_id on hand, not the original file's detected type.
 */
function resourceTypeForPublicId(publicId: string): "raw" | "image" {
	return publicId.endsWith(".pdf") ? "raw" : "image";
}

export type UploadReceiptResult =
	| { isDuplicate: true; publicId: string }
	| {
			isDuplicate: false;
			publicId: string;
			/** JPEG delivery URL, present only when the upload was HEIC. */
			convertedJpegUrl?: string;
	  };

async function resourceExists(
	publicId: string,
	resourceType: "raw" | "image",
): Promise<boolean> {
	try {
		await cloudinary.api.resource(publicId, {
			resource_type: resourceType,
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
	fileType: DetectableFileType,
): Promise<boolean> {
	const config = getConfig();
	cloudinary.config(config);
	const contentHash = computeContentHash(data);
	const storedPublicId = getStoredPublicId(userId, contentHash, fileType);
	return resourceExists(storedPublicId, RESOURCE_TYPE_BY_TYPE[fileType]);
}

/**
 * Uploads a receipt file to Cloudinary and detects duplicates by content
 * hash. Uses a deterministic public_id (receipts/{userId}/{sha256}) so the
 * same file always maps to the same resource. If the resource already
 * exists, returns isDuplicate: true and the file is not uploaded or scanned.
 *
 * HEIC uploads request an eager JPEG transform, since OpenAI's vision API
 * doesn't accept HEIC — `convertedJpegUrl` is Cloudinary's own decode of the
 * file, fetched by the caller instead of adding a HEIC-decode dependency to
 * the app.
 */
export async function uploadReceiptFile(
	data: Buffer,
	userId: string,
	fileType: DetectableFileType,
): Promise<UploadReceiptResult> {
	const config = getConfig();
	cloudinary.config(config);

	const contentHash = computeContentHash(data);
	const publicId = getPublicId(userId, contentHash);
	const storedPublicId = getStoredPublicId(userId, contentHash, fileType);
	const resourceType = RESOURCE_TYPE_BY_TYPE[fileType];

	const exists = await resourceExists(storedPublicId, resourceType);
	if (exists) {
		return { isDuplicate: true, publicId: storedPublicId };
	}

	return new Promise((resolve, reject) => {
		const options = {
			public_id: publicId,
			overwrite: false,
			resource_type: resourceType,
			filename_override: `receipt.${EXTENSION_BY_TYPE[fileType]}`,
			...(fileType === "heic"
				? { eager: [{ format: "jpg" }], eager_async: false }
				: {}),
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
				const eager = result.eager as { secure_url?: string }[] | undefined;

				resolve(
					wasExisting
						? { isDuplicate: true, publicId: actualPublicId }
						: {
								isDuplicate: false,
								publicId: actualPublicId,
								convertedJpegUrl: eager?.[0]?.secure_url,
							},
				);
			},
		);
		stream.write(data);
		stream.end();
	});
}

/**
 * The `public_id` a receipt file has, or would have once uploaded.
 *
 * Pure and local — no Cloudinary call — because the id is derived from the
 * file's content hash. Callers use it to look up the pending review that
 * already owns this file before deciding that an existing blob is a duplicate.
 */
export function receiptPublicId(
	data: Buffer,
	userId: string,
	fileType: DetectableFileType,
): string {
	return getStoredPublicId(userId, computeContentHash(data), fileType);
}

/**
 * Deletes a receipt file.
 *
 * Only ever called for a blob whose pending review expired: once a receipt is
 * saved, its file is what makes a re-upload of the same file a duplicate, so
 * it must outlive the review.
 */
export async function deleteReceiptFile(publicId: string): Promise<void> {
	const config = getConfig();
	cloudinary.config(config);
	await cloudinary.uploader.destroy(publicId, {
		resource_type: resourceTypeForPublicId(publicId),
		invalidate: true,
	});
}
