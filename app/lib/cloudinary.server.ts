import { createHash } from "node:crypto";
import { v2 as cloudinary, type ResourceApiResponse } from "cloudinary";
import { requireCloudinaryEnv } from "./env.server";
import {
	type DetectableFileType,
	EXTENSION_BY_TYPE,
	RESOURCE_TYPE_BY_TYPE,
} from "./file-type";
import { FILE_TOO_LARGE_MESSAGE, MAX_FILE_SIZE_BYTES } from "./receipt-upload";
import type { ReceiptUploadTicket } from "./receipt-upload-schema";

function getConfig() {
	const env = requireCloudinaryEnv();
	return {
		cloud_name: env.CLOUDINARY_CLOUD_NAME,
		api_key: env.CLOUDINARY_API_KEY,
		api_secret: env.CLOUDINARY_API_SECRET,
	};
}

/**
 * SHA-256 of `data`, as 64 lowercase hex digits — the dedupe identity every
 * stored receipt's `public_id` is built from. Exported for callers that never
 * see a browser-computed hash, like an email attachment.
 */
export function receiptContentHash(data: Buffer): string {
	return createHash("sha256").update(data).digest("hex");
}

function getPublicId(userId: string, contentHash: string): string {
	return `receipts/${userId}/${contentHash}`;
}

/**
 * The `public_id` a receipt file is stored at.
 *
 * A PDF is a `raw` resource and Cloudinary keeps its extension in the id, so it
 * lands at `{base}.pdf`. An image (`jpeg`/`png`/`heic`) lands at the bare
 * `{base}`: Cloudinary does not append the format to an image's public_id (the
 * `filename_override` we used to send never changed that), and the Admin API
 * 404s a suffixed image id — so an appended `.jpg`/`.heic` here produced an id
 * that `receiptFileExists` and `deleteReceiptFile` could not look up and that
 * `uploadToCloudinary` saw as "stored in an unexpected place".
 *
 * Exported because the upload pre-flight knows a file only by the SHA-256 the
 * browser computed — it never sees the bytes — and still has to name the
 * resource the browser is about to write.
 */
export function receiptStoredPublicId(
	userId: string,
	contentHash: string,
	fileType: DetectableFileType,
): string {
	const base = getPublicId(userId, contentHash);
	return RESOURCE_TYPE_BY_TYPE[fileType] === "raw"
		? `${base}.${EXTENSION_BY_TYPE[fileType]}`
		: base;
}

/**
 * Cloudinary resource type for a stored public_id, inferred from its
 * extension. Used by callers (like the pending-receipt expiry sweep) that
 * only have the public_id on hand, not the original file's detected type.
 */
function resourceTypeForPublicId(publicId: string): "raw" | "image" {
	return publicId.endsWith(".pdf") ? "raw" : "image";
}

/**
 * The `quality` a resize transform on a possibly-HEIC stored image uses —
 * every one of them except the PDF preview, which rasterizes fresh rather
 * than decoding a HEIC container.
 *
 * Not the plain `"auto"` a same-sized *unresized* transform elsewhere in this
 * file gets away with: `q_auto`'s content-aware analysis, combined with a
 * resize, 400s with "Cannot read grid descriptor" on a "grid" (tiled) HEIC —
 * the layout recent iPhones write and the same underlying decode #156 worked
 * around for the original-fetch path. `auto:good` skips that analysis pass
 * while still compressing adaptively; confirmed against a real grid HEIC
 * (2026-09-15, resized-transform sizes 1200w and 160x160 both), interleaved
 * against `"auto"` on the same stored image and repeated, that the plain
 * `"auto"` 400s where `"auto:good"` does not.
 */
const RESIZED_IMAGE_QUALITY = "auto:good";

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
	quality: RESIZED_IMAGE_QUALITY,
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

/**
 * {@link receiptPreviewUrl} for a saved receipt, known only by the id its
 * original is stored at. A PDF's original is the `raw` resource, which takes
 * no transformations, so its preview is the image-type copy beside it — an
 * image URL built from the raw id names a resource that was never uploaded.
 */
export function storedReceiptPreviewUrl(
	storedPublicId: string,
	fileType: DetectableFileType,
): string {
	return receiptPreviewUrl(
		fileType === "pdf" ? pdfPreviewPublicId(storedPublicId) : storedPublicId,
		fileType,
	);
}

/**
 * The tile the selected-files list shows next to a filename.
 *
 * Square and cropped rather than fitted: the list is a column of identical
 * rows, and a fitted thumbnail would make every row a different height for no
 * gain at 64 px.
 */
const THUMBNAIL_TRANSFORM = {
	width: 160,
	height: 160,
	crop: "fill",
	quality: RESIZED_IMAGE_QUALITY,
	fetch_format: "auto",
};

/**
 * Delivery URL of a small square thumbnail of a receipt already in Cloudinary.
 *
 * Composed on the server for the same reason every other delivery URL is:
 * `CLOUDINARY_CLOUD_NAME` is server-only, so a component could not build this
 * even if it wanted to.
 *
 * Only meaningful once the blob exists — the pre-flight returns it for a file
 * that is already stored, never for one the browser has yet to upload. A PDF
 * points at its image-type preview copy, since the raw resource it is stored
 * as takes no transformations at all.
 */
export function receiptThumbnailUrl(
	publicId: string,
	fileType: DetectableFileType,
): string {
	cloudinary.config(getConfig());
	return cloudinary.url(
		fileType === "pdf" ? pdfPreviewPublicId(publicId) : publicId,
		{
			resource_type: "image",
			type: "upload",
			secure: true,
			analytics: false,
			...THUMBNAIL_TRANSFORM,
			...(fileType === "pdf" ? { page: 1, density: 300, format: "jpg" } : {}),
		},
	);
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
 * Whether a stored receipt file exists at `publicId`.
 *
 * Existence alone is no longer a verdict. Now that the browser does the
 * uploading, a blob can outlive the request that created it — a closed tab
 * leaves one that no row references — so what the caller does with a `true`
 * depends on whether a saved receipt or a live review points at it. See
 * `classifyReceiptFile` in `receipt-ingest.server.ts`.
 */
export async function receiptFileExists(publicId: string): Promise<boolean> {
	cloudinary.config(getConfig());
	return resourceExists(publicId, resourceTypeForPublicId(publicId));
}

/** One `upload_stream` call, promisified. Only the PDF preview copy uses it. */
function uploadStream(
	data: Buffer,
	options: Record<string, unknown>,
): Promise<void> {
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
					// copy-lexicon-ignore: internal error, never shown to a user — always replaced by a generic message
					reject(new Error("Cloudinary upload returned no result"));
					return;
				}
				resolve();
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
 * Signs one direct-to-Cloudinary upload of a receipt file.
 *
 * The bytes used to travel in our own request body, where Vercel's 4.5 MB
 * proxy limit rejected a large phone photo before the function ever ran. They
 * now go straight to Cloudinary and the server fetches them back by
 * `public_id`, which keeps both things the extraction depends on intact: the
 * original resolution (`detail: "original"`) and the SHA-256 of the original
 * bytes that *is* the dedupe identity.
 *
 * The one signed parameter that names the file is `public_id` — bare, no
 * extension. Cloudinary stores an image at exactly that id and a PDF (`raw`) at
 * `{id}.pdf`, which is what {@link receiptStoredPublicId} returns and what
 * `uploadToCloudinary` checks the response against.
 *
 * Two parameters were dropped after they turned out to do nothing or harm:
 * - `filename_override: receipt.<ext>` — believed to append the extension to
 *   the stored image id. It does not; it only sets `original_filename`
 *   metadata the app never reads.
 * - `allowed_formats: <ext>` — a cheap "reject wrong bytes at the edge" guard.
 *   A value of `heic` (or any list containing it) makes Cloudinary refuse the
 *   whole request at its security layer with a misleading `403` "unsigned
 *   upload". `ingestReceiptFile` already re-sniffs the fetched bytes with
 *   `detectFileType` and deletes anything whose content does not produce the
 *   stored id, so the guarantee is unchanged.
 *
 * `overwrite: true` is what makes an orphaned blob recoverable: a browser that
 * uploaded and then closed the tab leaves a file no row references, and
 * without permission to write over it that file would report "already
 * uploaded" forever. Writing over it is safe precisely because the id is the
 * hash of the content — the only bytes that can land there are the same bytes.
 */
export function signReceiptUpload(
	userId: string,
	contentHash: string,
	fileType: DetectableFileType,
): ReceiptUploadTicket {
	const config = getConfig();
	cloudinary.config(config);

	const fields: Record<string, string> = {
		public_id: getPublicId(userId, contentHash),
		overwrite: "true",
		timestamp: String(Math.floor(Date.now() / 1000)),
	};

	const signature = cloudinary.utils.api_sign_request(
		fields,
		config.api_secret,
	);

	return {
		url: `https://api.cloudinary.com/v1_1/${config.cloud_name}/${RESOURCE_TYPE_BY_TYPE[fileType]}/upload`,
		fields: { ...fields, api_key: config.api_key, signature },
		publicId: receiptStoredPublicId(userId, contentHash, fileType),
	};
}

/**
 * Uploads a receipt's bytes directly, for a caller that has them in hand
 * already — email intake, where there is no browser to sign an upload
 * against.
 *
 * Mirrors {@link signReceiptUpload}'s options exactly, for the same reasons
 * documented there: no `filename_override` (it does nothing but metadata no
 * caller reads) and no `allowed_formats` (it 403s a HEIC upload at
 * Cloudinary's security layer). `overwrite: true` for the same reason too —
 * `publicId` is content-addressed, so the only bytes that can land there are
 * these ones, and permitting the overwrite is what recovers an orphaned blob
 * from an abandoned attempt.
 *
 * `publicId` is the caller's already-derived {@link receiptStoredPublicId} —
 * bare for an image, `{hash}.pdf` for a raw resource. The `.pdf` is stripped
 * before the call because Cloudinary appends the id's extension itself — but
 * only when it has one to append. A browser's signed form upload sends a
 * `File` with an actual filename Cloudinary infers `.pdf` from
 * ({@link signReceiptUpload} relies on exactly that); a `Buffer` streamed
 * through the Node SDK carries no filename at all, so without an explicit
 * `format` a raw upload here landed bare — one segment short of the id
 * `receiptStoredPublicId` promised everywhere else, which made every
 * email-forwarded PDF 404 the moment `ingestReceiptFile` looked it back up
 * (confirmed live 2026-09-17: `receiptFileExists` on the promised id came
 * back false, while the resource was sitting one path segment short of it).
 * `format` closes that gap for a raw upload; images need no equivalent since
 * their stored id was always meant to be bare.
 */
export async function uploadReceiptBuffer(
	publicId: string,
	data: Buffer,
	fileType: DetectableFileType,
): Promise<void> {
	cloudinary.config(getConfig());
	const resourceType = RESOURCE_TYPE_BY_TYPE[fileType];
	const uploadPublicId =
		resourceType === "raw"
			? publicId.slice(0, -(EXTENSION_BY_TYPE[fileType].length + 1))
			: publicId;
	await uploadStream(data, {
		public_id: uploadPublicId,
		overwrite: true,
		resource_type: resourceType,
		...(resourceType === "raw" ? { format: EXTENSION_BY_TYPE[fileType] } : {}),
	});
}

/**
 * Full-size JPEG delivery URL for a stored HEIC.
 *
 * OpenAI's vision API does not read HEIC, so this is the copy the model sees.
 * It replaces the eager `{ format: "jpg" }` transform the upload used to
 * request: Cloudinary derives on first request either way, and an eager entry
 * would have to be part of the signed parameter set, which the browser has no
 * business carrying. Full-size and not {@link PREVIEW_TRANSFORM} on purpose —
 * `detail: "original"` in the extraction depends on this copy's resolution.
 */
export function receiptJpegUrl(publicId: string): string {
	cloudinary.config(getConfig());
	return cloudinary.url(publicId, {
		resource_type: "image",
		type: "upload",
		secure: true,
		analytics: false,
		fetch_format: "jpg",
	});
}

/**
 * URL a stored receipt's original bytes are read back from.
 *
 * An image goes through the signed download API, not a CDN delivery URL.
 * Stored image ids are bare (see `receiptStoredPublicId`), and a bare delivery
 * URL is not a passthrough: Cloudinary decodes the file first, so a tiled
 * ("grid") HEIC — what recent iPhones write — comes back `400 Cannot read grid
 * descriptor`. Naming an extension avoids the decode only when it matches the
 * stored format; any other extension *converts*, and converted bytes no longer
 * hash to the id, which would reject a file `ingestReceiptFile` deliberately
 * accepts under a wrong image-format declaration. The download API with no
 * format returns the stored bytes whatever they are (checked against the prod
 * cloud, 2026-09-13).
 *
 * A PDF keeps its delivery URL: its `raw` id already ends in `.pdf`, and raw
 * resources are served as stored.
 */
export function receiptOriginalUrl(publicId: string): string {
	cloudinary.config(getConfig());
	const resourceType = resourceTypeForPublicId(publicId);
	if (resourceType === "image") {
		return cloudinary.utils.private_download_url(publicId, "", {
			resource_type: resourceType,
			type: "upload",
		});
	}
	return cloudinary.url(publicId, {
		resource_type: resourceType,
		type: "upload",
		secure: true,
		analytics: false,
	});
}

/**
 * Reads a stored receipt back as the `Buffer` the rest of the pipeline still
 * expects — `detectFileType`, `extractReceiptFromFile` and the PDF preview
 * upload are all untouched by the browser doing the uploading.
 *
 * This is an *outbound* fetch, so Vercel's 4.5 MB request-body limit does not
 * apply; the function's 2 GB does, and one in-flight file is ~30 MB of it. The
 * `Content-Length` check restores the per-file cap that used to be enforced on
 * `file.size` in the action, on the one copy of the number the client cannot
 * choose.
 */
export async function fetchReceiptOriginal(publicId: string): Promise<Buffer> {
	const response = await fetch(receiptOriginalUrl(publicId));
	if (!response.ok) {
		console.error(
			`Fetching stored receipt ${publicId} failed (${response.status})`,
		);
		throw new Error("Couldn't read the uploaded file. Try again.");
	}

	const declaredLength = Number(response.headers.get("content-length"));
	if (Number.isFinite(declaredLength) && declaredLength > MAX_FILE_SIZE_BYTES) {
		throw new Error(FILE_TOO_LARGE_MESSAGE);
	}

	const data = Buffer.from(await response.arrayBuffer());
	if (data.byteLength > MAX_FILE_SIZE_BYTES) {
		throw new Error(FILE_TOO_LARGE_MESSAGE);
	}
	return data;
}

/**
 * The screen-sized copy the review page renders beside the fields.
 *
 * An image needs nothing stored — the URL is a transformation of the file the
 * browser already uploaded. A PDF is a `raw` resource that no transformation
 * applies to, so its preview is a second upload of the same bytes as an
 * `image` first. `undefined` when that copy could not be stored: a picture is
 * worth no part of an extraction already paid for.
 */
export async function storeReceiptPreview(
	data: Buffer,
	publicId: string,
	fileType: DetectableFileType,
): Promise<string | undefined> {
	if (fileType !== "pdf") {
		return receiptPreviewUrl(publicId, fileType);
	}
	cloudinary.config(getConfig());
	return uploadPdfPreview(data, publicId);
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
	return receiptStoredPublicId(userId, receiptContentHash(data), fileType);
}

/**
 * Deletes a receipt file, and the image-type preview copy a PDF carries.
 *
 * Only ever called for a blob whose pending review was discarded: once a receipt is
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
	const result = await cloudinary.uploader.destroy(publicId, {
		resource_type: resourceTypeForPublicId(publicId),
		invalidate: true,
	});

	if (result.result === "not found") {
		// Compat shim for rows written before `receiptStoredPublicId` stopped
		// appending the extension to an image id (commit `65d0563`): their
		// stored id is `{sha256}.{jpg,png,heic}`, which Cloudinary never had —
		// the bare hash is what it actually stored the image at. Retrying once
		// on the un-suffixed id is what actually reaches the blob; without it
		// the "not found" above reads as a successful delete and the file is
		// orphaned for good (the caller only logs failures, it doesn't retry).
		const legacyMatch = publicId.match(
			/^(.*\/[0-9a-f]{64})\.(?:jpe?g|png|heic)$/,
		);
		if (legacyMatch) {
			const retried = await cloudinary.uploader.destroy(legacyMatch[1], {
				resource_type: "image",
				invalidate: true,
			});
			if (retried.result !== "ok") {
				console.warn(
					`Cloudinary destroy did not confirm deletion of "${legacyMatch[1]}":`,
					retried.result,
				);
			}
		} else {
			console.warn(
				`Cloudinary destroy did not confirm deletion of "${publicId}":`,
				result.result,
			);
		}
	} else if (result.result !== "ok") {
		console.warn(
			`Cloudinary destroy did not confirm deletion of "${publicId}":`,
			result.result,
		);
	}

	if (publicId.endsWith(".pdf")) {
		await cloudinary.uploader
			.destroy(pdfPreviewPublicId(publicId), {
				resource_type: "image",
				invalidate: true,
			})
			.catch(() => undefined);
	}
}

/** The most the Admin API lists per call. */
const LIST_PAGE_SIZE = 500;

/** How many files are deleted at once. */
const DELETE_CONCURRENCY = 10;

/**
 * Pages before giving up: far past any real account, and what stops a listing
 * that never empties.
 */
const MAX_LIST_PAGES = 50;

/** A PDF is `raw`; photos and PDF preview copies are `image`. */
const STORED_RESOURCE_TYPES = ["image", "raw"] as const;

/** Trailing slash included, so `user-1` never matches `user-10`'s files. */
function userFilesPrefix(userId: string): string {
	if (!/^[\w-]+$/.test(userId)) {
		throw new Error(`Not a user id: "${userId}"`);
	}
	return `receipts/${userId}/`;
}

async function listStoredFiles(
	prefix: string,
	resourceType: (typeof STORED_RESOURCE_TYPES)[number],
	cursor?: string,
): Promise<{ publicIds: string[]; nextCursor: string | undefined }> {
	const page: ResourceApiResponse = await cloudinary.api.resources({
		type: "upload",
		resource_type: resourceType,
		prefix,
		max_results: LIST_PAGE_SIZE,
		...(cursor ? { next_cursor: cursor } : {}),
	});
	return {
		publicIds: page.resources.map(({ public_id }) => public_id),
		nextCursor: page.next_cursor,
	};
}

/** The `public_id` of every file stored for this user, PDF preview copies included. */
export async function listUserFiles(userId: string): Promise<string[]> {
	const prefix = userFilesPrefix(userId);
	cloudinary.config(getConfig());

	const publicIds: string[] = [];
	for (const resourceType of STORED_RESOURCE_TYPES) {
		let cursor: string | undefined;
		do {
			const page = await listStoredFiles(prefix, resourceType, cursor);
			publicIds.push(...page.publicIds);
			cursor = page.nextCursor;
		} while (cursor);
	}
	return publicIds;
}

/**
 * Deletes every file stored for this user and returns how many went. Works
 * from the storage listing, not the database, so it also reaches files no row
 * names: ones uploaded but refused before a scan.
 *
 * One `destroy` per file rather than the Admin API's delete-by-prefix, which
 * doesn't clear the delivery cache by default: a deleted photo would stay
 * viewable at its old address.
 *
 * Throws unless every listed file is confirmed gone. Safe to run again.
 */
export async function deleteUserFiles(userId: string): Promise<number> {
	const prefix = userFilesPrefix(userId);
	cloudinary.config(getConfig());

	let deleted = 0;
	for (const resourceType of STORED_RESOURCE_TYPES) {
		deleted += await deleteStoredFiles(prefix, resourceType);
	}
	return deleted;
}

async function deleteStoredFiles(
	prefix: string,
	resourceType: (typeof STORED_RESOURCE_TYPES)[number],
): Promise<number> {
	let deleted = 0;
	for (let page = 0; page < MAX_LIST_PAGES; page++) {
		// Always the first page: the files of the last one are gone by now.
		const { publicIds } = await listStoredFiles(prefix, resourceType);
		if (publicIds.length === 0) return deleted;

		let deletedNow = 0;
		for (let i = 0; i < publicIds.length; i += DELETE_CONCURRENCY) {
			const results = await Promise.all(
				publicIds.slice(i, i + DELETE_CONCURRENCY).map(async (publicId) => {
					const { result } = await cloudinary.uploader.destroy(publicId, {
						resource_type: resourceType,
						invalidate: true,
					});
					if (result !== "ok" && result !== "not found") {
						throw new Error(`Couldn't delete a stored file: ${result}`);
					}
					return result;
				}),
			);
			deletedNow += results.filter((result) => result === "ok").length;
		}
		deleted += deletedNow;
		// Storage says every listed file is already gone, so the listing is only
		// behind.
		if (deletedNow === 0) return deleted;
	}
	throw new Error("Couldn't delete every stored file: too many to list");
}
