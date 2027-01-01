import type { ExportData } from "./types";

/**
 * What the files are made of, or null when it couldn't be loaded. A plain
 * `fetch`, not a fetcher, for the reason in `receipts-address.ts`.
 */
export async function readExport(): Promise<ExportData | null> {
	try {
		const response = await fetch("/resources/export");
		const isAnswer =
			response.ok &&
			response.headers.get("content-type")?.includes("application/json");
		// Signed out, it is the login page.
		if (!isAnswer) return null;
		// Our own endpoint, which returns an `ExportData`.
		return (await response.json()) as ExportData;
	} catch {
		return null;
	}
}
