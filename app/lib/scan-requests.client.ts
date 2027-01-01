import { loadUploadSchemas, UploadError } from "~/lib/cloudinary-upload.client";
import type { UploadedFileRef } from "~/lib/receipt-upload-schema";
import { MAX_ASKED, type ScanProgress } from "~/lib/scan-progress";

/** The browser's requests about scans, once a file is uploaded. */

const send = (method: "POST" | "DELETE", body: unknown) =>
	fetch("/api/scan-receipt", {
		method,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
		credentials: "same-origin",
		// Goes on when the page is closed right after.
		keepalive: true,
	});

export type ScanStart =
	| { kind: "started"; scansLeft?: number }
	/** The daily limit is reached, and nothing was read. */
	| { kind: "none-left" };

/** Has an uploaded file read. Sent twice, it is still read once. */
export async function startScan(file: UploadedFileRef): Promise<ScanStart> {
	const { ScanAnswerSchema } = await loadUploadSchemas();
	const response = await send("POST", {
		...file,
		filename: file.filename.slice(0, 255),
	});
	const answer = ScanAnswerSchema.safeParse(
		await response.json().catch(() => null),
	);
	if (!answer.success) {
		throw new UploadError("Couldn't scan this receipt. Try again.");
	}
	if ("error" in answer.data) {
		if (answer.data.noneLeft) return { kind: "none-left" };
		throw new UploadError(answer.data.error);
	}
	return { kind: "started", scansLeft: answer.data.scansLeft };
}

/** Drops a file that couldn't be read from what the server remembers. */
export async function forgetScan(hash: string): Promise<void> {
	// It only comes back as a photo to remove again.
	await send("DELETE", { hash }).catch(() => undefined);
}

/**
 * How these files are doing, or null when nobody could say: dropped, offline or
 * signed out. That tells nothing about the scans themselves, which go on.
 */
export async function askScans(
	hashes: readonly string[],
): Promise<ScanProgress | null> {
	const query = new URLSearchParams(
		hashes.slice(0, MAX_ASKED).map((hash) => ["hash", hash]),
	);
	try {
		const response = await fetch(`/resources/scan-progress?${query}`);
		const isAnswer =
			response.ok &&
			response.headers.get("content-type")?.includes("application/json");
		// Our own endpoint, built from `ScanProgress` itself.
		return isAnswer ? ((await response.json()) as ScanProgress) : null;
	} catch {
		return null;
	}
}
