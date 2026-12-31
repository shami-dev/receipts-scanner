import { and, eq, inArray, lt } from "drizzle-orm";
import { DEMO_USER, demoIsLoaded } from "~/lib/demo.server";
import { demoPicturePath } from "~/lib/demo-picture.server";
import {
	demoAnchor,
	SAMPLE_RECEIPTS,
	sampleDate,
	savedSamples,
	scannedSamples,
} from "~/lib/demo-receipts.server";
import { fileItem, taxonomyInserts } from "~/lib/product-rows.server";
import {
	insertProductIfMissing,
	insertReceiptItem,
	productIdFor,
	resolveStore,
} from "~/lib/receipts.server";
import {
	type WriteStatement,
	writeAtomically,
} from "~/lib/write-atomically.server";
import { db, schema } from "../../db";

const { pendingReceipts, receiptExtractions, receiptItems, receipts, stores } =
	schema;

/** What the pending rows hold that depends on the anchor. */
function pendingValues(anchor: Date) {
	return scannedSamples(anchor).map(({ id, extracted, scannedAt }) => ({
		id,
		extracted,
		previewUrl: demoPicturePath(id, anchor),
		createdAt: scannedAt,
	}));
}

/**
 * Loads the sample account, replacing whatever it held: run it again after the
 * samples change. All of it lands or none of it does, so a visitor never sees
 * it half loaded.
 *
 * Doesn't go through `persistExtractedReceipts`, which teaches the shared
 * product aliases: invented products would then decide how real accounts' scans
 * are classified. The rows are the ones a save writes, minus the aliases.
 * Stores, categories and products are shared between accounts, so an existing
 * one is reused as it is and only missing ones are added.
 */
export async function seedDemo(
	now: Date = new Date(),
): Promise<{ receiptCount: number; reviewCount: number }> {
	const anchor = demoAnchor(now);
	const samples = savedSamples(anchor);
	const reviews = pendingValues(anchor);
	const userId = DEMO_USER.id;

	const storeIds = new Map<string, string>();
	const storeInserts: WriteStatement[] = [];
	for (const { store } of samples) {
		if (storeIds.has(store.name)) continue;
		const { id, insert } = await resolveStore(store);
		storeIds.set(store.name, id);
		if (insert) storeInserts.push(db.insert(stores).values(insert));
	}

	const filings = samples.flatMap(({ items }) =>
		items.map((item) => fileItem(item, userId)),
	);
	const productInserts = new Map<string, WriteStatement>();
	const receiptWrites: WriteStatement[] = [];
	for (const sample of samples) {
		const storeId = storeIds.get(sample.store.name);
		if (storeId === undefined) throw new Error("Store wasn't resolved.");
		receiptWrites.push(
			db.insert(receipts).values({
				id: sample.id,
				userId,
				storeId,
				transactionDate: sample.date,
				totalPaidCents: sample.totalPaidCents,
				currency: "EUR",
				// No `sourcePublicId`: there is no stored file. The pictures are
				// drawn, see `demoPictureUrl`.
				sourceFilename: `${sample.id}.jpg`,
			}),
		);
		for (const item of sample.items) {
			const { key, productTypeId } = fileItem(item, userId);
			productInserts.set(
				`${key}|${item.rawName}`,
				insertProductIfMissing(productTypeId, item.rawName),
			);
			receiptWrites.push(
				insertReceiptItem(
					sample.id,
					productIdFor(productTypeId, item.rawName),
					item,
				),
			);
		}
	}

	const { name, email } = DEMO_USER;
	const ownReceiptIds = db
		.select({ id: receipts.id })
		.from(receipts)
		.where(eq(receipts.userId, userId));
	await writeAtomically([
		db
			.insert(schema.user)
			.values({ id: userId, name, email })
			.onConflictDoUpdate({ target: schema.user.id, set: { name, email } }),
		db
			.delete(receiptItems)
			.where(inArray(receiptItems.receiptId, ownReceiptIds)),
		db.delete(receiptExtractions).where(eq(receiptExtractions.userId, userId)),
		db.delete(receipts).where(eq(receipts.userId, userId)),
		db.delete(pendingReceipts).where(eq(pendingReceipts.userId, userId)),
		...storeInserts,
		...taxonomyInserts(filings),
		...productInserts.values(),
		...receiptWrites,
		db.insert(pendingReceipts).values(
			reviews.map((review) => ({
				...review,
				userId,
				// Required and unique per account, but names no file.
				cloudinaryPublicId: `demo/${review.id}`,
				filename: `${review.id}.jpg`,
				contentType: "image/svg+xml",
			})),
		),
	]);

	return { receiptCount: samples.length, reviewCount: reviews.length };
}

let loading: Promise<unknown> | null = null;

/** Loads the samples once, however many visitors are waiting for them. */
export async function loadDemo(now?: Date): Promise<void> {
	loading ??= seedDemo(now).finally(() => {
		loading = null;
	});
	await loading;
}

/** The anchor this process last saw the stored dates at, in epoch ms. */
let datedFrom: number | null = null;

/**
 * Moves the sample dates up to this week's anchor, so the demo never looks
 * abandoned. Called for every request made as the demo user (`requireUser`):
 * an open demo cookie skips `/demo`, so a check there would miss visitors.
 *
 * Nothing about the visitor decides what is written. Each row gets the date
 * the sample code gives it for this week, never a shift of what is stored, so
 * two visitors arriving together write the same thing, and a row is only ever
 * moved forward, so a server with a slow clock can't undo it. Once a process
 * has seen this week's dates it doesn't ask the database again until Monday.
 */
export async function refreshDemoDates(now: Date = new Date()): Promise<void> {
	const anchor = demoAnchor(now);
	if (datedFrom === anchor.getTime()) return;

	const newest = SAMPLE_RECEIPTS[SAMPLE_RECEIPTS.length - 1];
	const rows = await db.query.receipts.findMany({
		columns: { id: true, transactionDate: true },
		where: eq(receipts.userId, DEMO_USER.id),
	});
	const dates = new Map(rows.map((row) => [row.id, row.transactionDate]));
	const stored = dates.get(newest.id);
	if (!stored || !SAMPLE_RECEIPTS.every(({ id }) => dates.has(id))) {
		// The samples in the code are newer than the ones in the database. The
		// demo user isn't there at all where nobody ever loaded the demo, and a
		// cookie from elsewhere is no reason to.
		if (!(await demoIsLoaded())) return;
		await loadDemo(now);
		datedFrom = anchor.getTime();
		return;
	}

	if (stored < sampleDate(newest, anchor)) {
		await writeAtomically([
			...savedSamples(anchor).map(({ id, date }) =>
				db
					.update(receipts)
					.set({ transactionDate: date })
					.where(
						and(
							eq(receipts.id, id),
							eq(receipts.userId, DEMO_USER.id),
							lt(receipts.transactionDate, date),
						),
					),
			),
			...pendingValues(anchor).map(({ id, ...values }) =>
				db
					.update(pendingReceipts)
					.set(values)
					.where(
						and(
							eq(pendingReceipts.id, id),
							eq(pendingReceipts.userId, DEMO_USER.id),
							lt(pendingReceipts.createdAt, values.createdAt),
						),
					),
			),
		]);
	}
	datedFrom = anchor.getTime();
}
