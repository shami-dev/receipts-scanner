/**
 * Reads, or replaces, the address for forwarding receipts, from the menu. A
 * plain `fetch`, not a fetcher: a fetcher that can't reach the server swaps the
 * whole page for the error screen, and here the menu can say it and offer to
 * try again. Resolves to null when it didn't work.
 */
async function askForAddress(method: "GET" | "POST"): Promise<string | null> {
	try {
		const response = await fetch("/resources/receipts-address", { method });
		if (!response.ok) return null;
		const body: unknown = await response.json();
		return typeof body === "object" &&
			body !== null &&
			"address" in body &&
			typeof body.address === "string"
			? body.address
			: null;
	} catch {
		return null;
	}
}

export const readReceiptsAddress = () => askForAddress("GET");
export const replaceReceiptsAddress = () => askForAddress("POST");
