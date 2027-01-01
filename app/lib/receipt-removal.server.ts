/** Deleting a saved receipt, and how that is undone. */

import { and, eq, inArray, sql } from "drizzle-orm";
import {
	deletedReceiptKeeping,
	deletedReceiptRelease,
	findDeletedReceipt,
	UNDO_MS,
} from "~/lib/pending-receipt.server";
import {
	getReceiptForUser,
	listExistingReceiptIds,
	receiptDeletion,
} from "~/lib/receipts.server";
import { purgeLater } from "~/lib/review-outcome.server";
import { savedReceiptToExtraction } from "~/lib/saved-receipt-draft";
import {
	stopIf,
	type WriteStatement,
	wasStopped,
	writeAtomically,
} from "~/lib/write-atomically.server";
import { db, schema } from "../../db";

const { receiptExtractions, receiptItems, receipts } = schema;

/** A receipt's own rows, as they are kept for Undo. */
interface ReceiptRows {
	receipt: typeof receipts.$inferSelect;
	/** In the order they were printed. */
	items: (typeof receiptItems.$inferSelect)[];
	extractions: (typeof receiptExtractions.$inferSelect)[];
}

/** JSON has no dates, and its own way of writing them. */
type Stored<Row> = {
	[Key in keyof Row]: Row[Key] extends Date ? string : Row[Key];
};
interface StoredRows {
	receipt: Stored<ReceiptRows["receipt"]>;
	items: ReceiptRows["items"];
	extractions: Stored<ReceiptRows["extractions"][number]>[];
}

async function readRows(
	userId: string,
	id: string,
): Promise<ReceiptRows | null> {
	const own = and(eq(receipts.id, id), eq(receipts.userId, userId));
	const [[receipt], items, extractions] = await Promise.all([
		db.select().from(receipts).where(own),
		db
			.select()
			.from(receiptItems)
			.where(
				inArray(
					receiptItems.receiptId,
					db.select({ id: receipts.id }).from(receipts).where(own),
				),
			)
			.orderBy(sql`rowid`),
		db
			.select()
			.from(receiptExtractions)
			.where(
				and(
					eq(receiptExtractions.receiptId, id),
					eq(receiptExtractions.userId, userId),
				),
			),
	]);
	return receipt ? { receipt, items, extractions } : null;
}

/**
 * Deletes a saved receipt. Its rows go at once, and are kept aside for a minute
 * with its photo, which is how long this can be undone. False when it isn't
 * there, or not this user's.
 */
export async function deleteReceipt(
	userId: string,
	id: string,
): Promise<boolean> {
	const [rows, detail] = await Promise.all([
		readRows(userId, id),
		getReceiptForUser(userId, id),
	]);
	if (!rows || !detail) return false;
	try {
		await writeAtomically([
			// Deleted in another tab since.
			stopIf(
				sql`not exists (select 1 from ${receipts} where ${receipts.id} = ${id} and ${receipts.userId} = ${userId})`,
			),
			...deletedReceiptKeeping(userId, {
				id,
				publicId: detail.sourcePublicId,
				filename: detail.sourceFilename,
				contentType: detail.sourceContentType,
				extracted: savedReceiptToExtraction(detail),
				rows,
			}),
			...receiptDeletion(db, userId, [id]),
		]);
	} catch (error) {
		if (wasStopped(error)) return false;
		throw error;
	}
	purgeLater(userId, UNDO_MS + 1000);
	return true;
}

/**
 * Puts a receipt deleted a moment ago back as it was. Returns whether it is
 * there now, so asking twice gives the same answer.
 */
export async function undoDeletion(
	userId: string,
	id: string,
): Promise<boolean> {
	const kept = await findDeletedReceipt(userId, id);
	if (kept !== null) {
		const { first, last } = deletedReceiptRelease(userId, id);
		try {
			await writeAtomically([
				first,
				// Written by `deleteReceipt` from these very rows.
				...insertRows(kept as StoredRows),
				last,
			]);
		} catch (error) {
			// Gone for good since, or brought back by another tab.
			if (!wasStopped(error)) throw error;
		}
	}
	return (await listExistingReceiptIds(userId, [id])).length > 0;
}

function insertRows({
	receipt,
	items,
	extractions,
}: StoredRows): WriteStatement[] {
	return [
		db.insert(receipts).values({
			...receipt,
			transactionDate: new Date(receipt.transactionDate),
		}),
		// One by one, as they were saved: their order is the order on the paper.
		...items.map((item) => db.insert(receiptItems).values(item)),
		...extractions.map((extraction) =>
			db.insert(receiptExtractions).values({
				...extraction,
				createdAt: new Date(extraction.createdAt),
			}),
		),
	];
}
