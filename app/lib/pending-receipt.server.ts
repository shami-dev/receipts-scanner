import { randomUUID } from "node:crypto";
import type { ExtractedReceipt } from "~/lib/openai.server";

export const PENDING_TTL_MS = 60 * 60 * 1000; // 1 hour

export type PendingReceiptEntry = {
	filename: string;
	pdfBuffer: Buffer;
	extracted: ExtractedReceipt;
	createdAt: number;
};

const store = new Map<string, PendingReceiptEntry>();

function cleanupExpired() {
	const now = Date.now();
	for (const [token, entry] of store.entries()) {
		if (now - entry.createdAt > PENDING_TTL_MS) {
			store.delete(token);
		}
	}
}

export function setPendingReceipt(
	entry: Omit<PendingReceiptEntry, "createdAt">,
): string {
	cleanupExpired();
	const token = randomUUID();
	store.set(token, { ...entry, createdAt: Date.now() });
	return token;
}

export function getPendingReceipt(
	token: string,
): PendingReceiptEntry | undefined {
	cleanupExpired();
	const entry = store.get(token);
	if (!entry) return undefined;
	if (Date.now() - entry.createdAt > PENDING_TTL_MS) {
		store.delete(token);
		return undefined;
	}
	return entry;
}

export function deletePendingReceipt(token: string): void {
	store.delete(token);
}
