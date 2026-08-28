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
			/**
			 * Screen-sized, browser-renderable copy of the receipt, for the
			 * review page. Absent only when the copy could not be stored — a
			 * preview is worth no part of an extraction already paid for.
			 */
			previewUrl?: string;
	  };

/**
 * The preview the review page renders beside the fields.
 *
 * Sized rather than original: an 8 MP phone photo is ~4 MB to ship and no more
 * readable at 1200 px wide than at 4000, and `c_limit` never upscales a small
 * scan, so a modest one is left alone. `f_auto` because HEIC is the one format
 * here no browser can decode, and because it lets the delivered bytes follow
 * whatever the requesting browser accepts.
 */
const PREVIEW_TRANSFORM = {
	width: 1200,
	crop: "limit",
	quality: "auto",
	fetch_format: "auto",
};

/**
 * The same preview, for a PDF.
 *
 * `page: 1` because a receipt is its first page, `density` because Cloudinary
 * rasterizes at 150 dpi by default — enough for a text document, not for the
 * thin thermal print a receipt is set in — and an explicit `format` because a
 * PDF has no browser-renderable form until one is named.
 */
const PDF_PREVIEW_TRANSFORM = {
	width: 1200,
	crop: "limit",
	quality: "auto",
	page: 1,
	density: 300,
	format: "jpg",
};

/** Suffix of the image-type copy of a PDF that exists only to be previewed. */
const PDF_PREVIEW_SUFFIX = "_preview";

/**
 * A PDF reaches Cloudinary as a `raw` resource, which no transformation
 * applies to — so its preview is a second upload of the same bytes as an
 * `image`, at a derived public id. The raw blob, its public id and the dedupe
 * identity that hangs off it are untouched.
 */
export function pdfPreviewPublicId(rawPublicId: string): string {
	return `${rawPublicId.replace(/\.pdf$/, "")}${PDF_PREVIEW_SUFFIX}`;
}

/**
 * Delivery URL of the preview for an already-uploaded receipt.
 *
 * Built rather than read back from an eager transform's response: Cloudinary
 * derives an image on first request anyway, so composing the URL costs no
 * upload latency, keeps a failed derivation out of the path that has already
 * spent OpenAI credit, and does not depend on the shape or ordering of the
 * `eager` array. The resulting URL is public but unguessable — the path is the
 * file's SHA-256 — which is the same exposure the stored original has always
 * had.
 */
export function receiptPreviewUrl(
	previewPublicId: string,
	fileType: DetectableFileType,
): string {
	cloudinary.config(getConfig());
	return cloudinary.url(previewPublicId, {
		resource_type: "image",
		type: "upload",
		secure: true,
		// Keeps the SDK's `?_a=` analytics parameter out of a URL that is
		// stored in the database and rendered in an `<img>`.
		analytics: false,
		...(fileType === "pdf" ? PDF_PREVIEW_TRANSFORM : PREVIEW_TRANSFORM),
	});
}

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

type UploadStreamResult = {
	publicId: string;
	wasExisting: boolean;
	eagerUrls: (string | undefined)[];
};

/** One `upload_stream` call, promisified. */
function uploadStream(
	data: Buffer,
	options: Record<string, unknown>,
): Promise<UploadStreamResult> {
	return new Promise((resolve, reject) => {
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
				const eager = result.eager as { secure_url?: string }[] | undefined;
				resolve({
					publicId: result.public_id as string,
					// Cloudinary's own signal that the upload hit an existing resource.
					wasExisting: result.existing === true,
					eagerUrls: (eager ?? []).map((entry) => entry.secure_url),
				});
			},
		);
		stream.write(data);
		stream.end();
	});
}

/**
 * Uploads a PDF a second time as an `image`, purely so it can be previewed,
 * and returns the URL that image is delivered at.
 *
 * Best effort by design: the caller has already paid OpenAI for this receipt,
 * and a review with no picture beside it is far better than an upload that
 * fails at the last step. Returns `undefined` when the copy could not be
 * stored — the only case where the URL would not resolve.
 *
 * `overwrite: false` makes an existing copy a success rather than a second
 * write: the bytes are content-addressed, so whatever is already there is
 * this same PDF.
 */
async function uploadPdfPreview(
	data: Buffer,
	rawPublicId: string,
): Promise<string | undefined> {
	const previewPublicId = pdfPreviewPublicId(rawPublicId);
	try {
		await uploadStream(data, {
			public_id: previewPublicId,
			overwrite: false,
			resource_type: "image",
		});
		return receiptPreviewUrl(previewPublicId, "pdf");
	} catch {
		return undefined;
	}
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
 * the app. That copy is deliberately full-size: it is what the model reads.
 *
 * Every format also gets a screen-sized `previewUrl` for the review page. For
 * images that is a transformation of the stored file and costs nothing here;
 * a PDF is a `raw` resource no transformation applies to, so it is uploaded a
 * second time as an image first.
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

	const result = await uploadStream(data, {
		public_id: publicId,
		overwrite: false,
		resource_type: resourceType,
		filename_override: `receipt.${EXTENSION_BY_TYPE[fileType]}`,
		...(fileType === "heic"
			? { eager: [{ format: "jpg" }], eager_async: false }
			: {}),
	});

	if (result.wasExisting) {
		return { isDuplicate: true, publicId: result.publicId };
	}

	return {
		isDuplicate: false,
		publicId: result.publicId,
		...(fileType === "heic" ? { convertedJpegUrl: result.eagerUrls[0] } : {}),
		previewUrl:
			fileType === "pdf"
				? await uploadPdfPreview(data, result.publicId)
				: receiptPreviewUrl(result.publicId, fileType),
	};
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
 * Deletes a receipt file, and the image-type preview copy a PDF carries.
 *
 * Only ever called for a blob whose pending review expired: once a receipt is
 * saved, its file is what makes a re-upload of the same file a duplicate, so
 * it must outlive the review.
 *
 * The preview is deleted best-effort and second: it is a derivative nothing
 * else references, and an old PDF that predates previews has none, so a
 * failure there must not look like a failure to delete the receipt itself.
 *
 * A PDF that *was* saved keeps its preview copy for the same reason it keeps
 * the original — deliberately, since the raw file has no browser-renderable
 * form and the copy is the only thing that could ever show a saved receipt.
 */
export async function deleteReceiptFile(publicId: string): Promise<void> {
	const config = getConfig();
	cloudinary.config(config);
	await cloudinary.uploader.destroy(publicId, {
		resource_type: resourceTypeForPublicId(publicId),
		invalidate: true,
	});
	if (publicId.endsWith(".pdf")) {
		await cloudinary.uploader
			.destroy(pdfPreviewPublicId(publicId), {
				resource_type: "image",
				invalidate: true,
			})
			.catch(() => {});
	}
}
