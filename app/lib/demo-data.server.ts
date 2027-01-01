import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt } from "drizzle-orm";
import { DEMO_USER, demoIsLoaded } from "~/lib/demo.server";
import { copyIdOf, demoPicturePath } from "~/lib/demo-picture.server";
import {
	demoAnchor,
	SAMPLE_RECEIPTS,
	SAMPLE_REVIEWS,
	sampleDate,
	savedSamples,
	scannedSamples,
} from "~/lib/demo-receipts.server";
import { normalizeProductName } from "~/lib/product-name";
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

const {
	pendingReceipts,
	productAliases,
	receiptExtractions,
	receiptItems,
	receipts,
	stores,
} = schema;

/** What the pending rows hold that depends on the anchor. */
function pendingValues(anchor: Date) {
	return scannedSamples(anchor).map(({ id, extracted, scannedAt }) => ({
		id,
		extracted,
		previewUrl: demoPicturePath(id, anchor),
		createdAt: scannedAt,
	}));
}

/** What the others hold. A file is required, and one per account, but there is none. */
const drawnFile = (id: string) => ({
	cloudinaryPublicId: `demo/${id}`,
	filename: `${id}.jpg`,
	contentType: "image/svg+xml",
});

/**
 * Hangs the receipts that wait in the demo up in someone's own account, where
 * they can be saved and discarded.
 *
 * Only for a database without anyone's receipts in it (`/demo/try` checks): what
 * earlier accounts taught it about these products is forgotten, for them to be
 * asked about again, and that part is shared by all of its accounts.
 */
export async function addSampleReviews(
	userId: string,
	now: Date = new Date(),
): Promise<void> {
	const reviews = pendingValues(demoAnchor(now));
	const names = reviews.flatMap(({ extracted }) =>
		extracted.receipt.items.map(({ rawName }) => normalizeProductName(rawName)),
	);
	await writeAtomically([
		db
			.delete(productAliases)
			.where(
				and(
					isNull(productAliases.userId),
					inArray(productAliases.normalizedName, names),
				),
			),
		db.insert(pendingReceipts).values(
			reviews.map(({ id, ...values }) => ({
				...values,
				...drawnFile(id),
				id: randomUUID(),
				userId,
			})),
		),
	]);
}

/** How many of the latest saved receipts someone gets to try things out on. */
const TO_TRY = 80;

/**
 * Saves the demo's latest receipts in someone's own account, where they can be
 * edited and deleted, with the last of them saved twice. Their pictures are
 * drawn as the demo's are, by the sample each is a copy of (`demoPictureUrl`).
 */
export async function addSampleReceipts(
	userId: string,
	now: Date = new Date(),
): Promise<void> {
	const latest = savedSamples(demoAnchor(now))
		.sort((a, b) => a.date.getTime() - b.date.getTime())
		.slice(-TO_TRY);
	const copies = [...latest, ...latest.slice(-1)].map((sample) => ({
		...sample,
		id: copyIdOf(sample.id),
	}));
	await writeAtomically(await sampleWrites(copies, userId));
}

/**
 * The rows of samples saved in an account: the ones a save writes, minus the
 * product aliases. Stores, categories and products are shared between accounts,
 * so an existing one is reused as it is and only missing ones are added.
 */
async function sampleWrites(
	samples: ReturnType<typeof savedSamples>,
	userId: string,
): Promise<WriteStatement[]> {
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
	return [
		...storeInserts,
		...taxonomyInserts(filings),
		...productInserts.values(),
		...receiptWrites,
	];
}

/**
 * Loads the sample account, replacing whatever it held: run it again after the
 * samples change. All of it lands or none of it does, so a visitor never sees
 * it half loaded.
 *
 * Doesn't go through `persistExtractedReceipts`, which teaches the shared
 * product aliases: invented products would then decide how real accounts' scans
 * are classified.
 */
export async function seedDemo(
	now: Date = new Date(),
): Promise<{ receiptCount: number; reviewCount: number }> {
	const anchor = demoAnchor(now);
	const samples = savedSamples(anchor);
	const reviews = pendingValues(anchor);
	const userId = DEMO_USER.id;
	const writes = await sampleWrites(samples, userId);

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
		...writes,
		db.insert(pendingReceipts).values(
			reviews.map((review) => ({
				...review,
				...drawnFile(review.id),
				userId,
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
	const [rows, waiting] = await Promise.all([
		db.query.receipts.findMany({
			columns: { id: true, transactionDate: true },
			where: eq(receipts.userId, DEMO_USER.id),
		}),
		db.query.pendingReceipts.findMany({
			columns: { id: true },
			where: eq(pendingReceipts.userId, DEMO_USER.id),
		}),
	]);
	const dates = new Map(rows.map((row) => [row.id, row.transactionDate]));
	const stored = dates.get(newest.id);
	const isLoaded =
		SAMPLE_RECEIPTS.every(({ id }) => dates.has(id)) &&
		SAMPLE_REVIEWS.every(({ id }) => waiting.some((row) => row.id === id));
	if (!stored || !isLoaded) {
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
