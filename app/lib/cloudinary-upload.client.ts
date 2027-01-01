import { describeError } from "./describe-error";
import { type DetectableFileType, detectFileType } from "./file-type";
import type { PreflightRequest } from "./receipt-upload";
import type {
	PreflightResponse,
	ReceiptUploadTicket,
} from "./receipt-upload-schema";

/**
 * The browser's half of the upload.
 *
 * Vercel rejects a request body over 4.5 MB at the proxy, before the function
 * runs, so a large phone photo could never reach the `/upload` action at all.
 * It does not have to: Cloudinary takes the file directly, and the server
 * fetches it back by `public_id`. The two things the pipeline depends on are
 * untouched — the file's original resolution, and the SHA-256 of the original
 * bytes that is its dedupe identity.
 *
 * The hash is computed here for the same reason: the pre-flight has to name
 * the file without being sent it.
 */

/**
 * The two things the pre-flight needs about a file, read in one pass.
 *
 * The type is sniffed with the same `detectFileType` the server runs, not
 * guessed from the extension, because it decides which extension the stored
 * `public_id` carries — a wrong guess would put the file at an id the server
 * then refuses. It is still only a declaration: the server sniffs the bytes it
 * fetched back and rejects anything that disagrees.
 */
export async function readReceiptFile(
	file: File,
): Promise<{ hash: string; fileType: DetectableFileType | null }> {
	// Only a head start on the check that comes next, which reports a failure.
	loadUploadSchemas().catch(() => undefined);
	const bytes = await file.arrayBuffer();
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	const hash = Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
	return { hash, fileType: detectFileType(new Uint8Array(bytes)) };
}

const GENERIC_ERROR = "Couldn't check this receipt. Try again.";

/** A failure worded for the person, so its message can go on the page. */
export class UploadError extends Error {}

/**
 * What a row says when checking or uploading its file fails. Anything this
 * module didn't word itself is the browser's or a library's own text, such as
 * "Failed to fetch" or Safari's "Load failed", so it is logged and replaced.
 */
export function uploadErrorMessage(err: unknown, fallback: string): string {
	if (err instanceof UploadError) return err.message;
	console.error(describeError(err));
	return fallback;
}

/**
 * Fetched on the first file, then kept by the browser for the rest. The likely
 * reason it fails is a tab left open across a deploy, and only a reload gets
 * past that. The picked files are kept through one.
 */
export async function loadUploadSchemas() {
	try {
		return await import("./receipt-upload-schema");
	} catch {
		// `navigator.onLine` can't say why: it is true on a signal too weak to use,
		// and again already when the signal is back by now. So the server is asked.
		// Without an answer this throws what any lost request does, and the photo
		// is sent by itself once there is a connection.
		await fetch("/favicon.svg", { method: "HEAD", cache: "no-store" });
	}
	try {
		return await import("./receipt-upload-schema");
	} catch (error) {
		throw new UploadError(
			"Couldn't check this receipt. Reload the page and try again.",
			{ cause: error },
		);
	}
}

/**
 * Asks the server what this file is and, when it should be uploaded, where to
 * put it. Sends the hash, never the bytes.
 *
 * The response is parsed against a schema, not just cast: it came back
 * through `fetch`, outside the type checker's reach, and a response that
 * merely looks right (a field renamed on the server, a proxy that mangled the
 * body) would otherwise flow straight into an upload against whatever was
 * left standing.
 */
export async function preflightReceipt(
	hash: string,
	fileType: DetectableFileType,
): Promise<PreflightResponse> {
	const body: PreflightRequest = { hash, fileType };
	// First, so a check whose answer couldn't be read isn't spent.
	const { PreflightErrorSchema, PreflightResponseSchema } =
		await loadUploadSchemas();
	const response = await fetch("/api/check-duplicate", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
		credentials: "same-origin",
	});

	const reply: unknown = await response.json().catch(() => null);
	// A refusal has a shape of its own, so it is read before the answer's is
	// asked for: the daily limit's sentence is the only thing that says trying
	// again won't help yet.
	if (!response.ok) {
		const refusal = PreflightErrorSchema.safeParse(reply);
		throw new UploadError(refusal.success ? refusal.data.error : GENERIC_ERROR);
	}
	const parsed = PreflightResponseSchema.safeParse(reply);
	if (!parsed.success) {
		throw new UploadError(GENERIC_ERROR);
	}
	return parsed.data;
}

/**
 * Uploads the file with a ticket the server signed, and returns the id it
 * landed at.
 *
 * The returned `public_id` is compared against the one the ticket named rather
 * than trusted: every stored id in the database was produced by Cloudinary's
 * answer to the same `public_id` + `filename_override` pair, and if that
 * answer ever changed shape, dedupe would quietly start missing instead of
 * failing here.
 */
export async function uploadToCloudinary(
	file: File,
	ticket: ReceiptUploadTicket,
	signal?: AbortSignal,
): Promise<string> {
	const { CloudinaryUploadResponseSchema } = await loadUploadSchemas();
	const form = new FormData();
	for (const [key, value] of Object.entries(ticket.fields)) {
		form.append(key, value);
	}
	form.append("file", file);

	const response = await fetch(ticket.url, {
		method: "POST",
		body: form,
		signal,
	});
	if (!response.ok) {
		// The image host's own wording is the only thing that says *why* a file
		// was refused — a rejected format, a stale ticket, a misconfigured key.
		// A bare "try again" used to send all of that to nowhere; this at least
		// puts the real reason in the console. The row itself stays plain-language
		// — a raw provider error code helps no one reading the upload list.
		const body = (await response.json().catch(() => null)) as {
			error?: { message?: string };
		} | null;
		console.error(
			`Cloudinary upload failed (${response.status})`,
			body?.error?.message ?? "(no message)",
		);
		throw new UploadError(
			"Couldn't upload this file. Try again, or choose a different file.",
		);
	}

	const parsed = CloudinaryUploadResponseSchema.safeParse(
		await response.json().catch(() => null),
	);
	if (!parsed.success || parsed.data.public_id !== ticket.publicId) {
		throw new UploadError("Your receipt was stored in an unexpected place.");
	}
	return ticket.publicId;
}
