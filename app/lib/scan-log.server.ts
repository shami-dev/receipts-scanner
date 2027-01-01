import { randomUUID } from "node:crypto";
import { eq, type SQL, sql } from "drizzle-orm";
import type {
	IngestFailureReason,
	IngestFix,
} from "~/lib/receipt-ingest.server";
import { db, schema } from "../../db";

/**
 * The scans of each user that are under way, and the ones that failed.
 *
 * Each photo is a scan of its own, and goes on after the request that started
 * it was answered. What it turns up is a review, which `pending_receipts` has.
 * This is the rest: enough for `/upload` to say how every photo is doing, also
 * after a reload, and for the same photo sent twice to be read once.
 *
 * One row per user, in `last_upload_batch`: `ok` holds the scans under way and
 * `failed` the ones that failed. The columns are named for what the row held
 * before, and entries from then have no `hash` and are dropped. Every write is
 * one statement that changes its own entry only, as several scans end at once.
 */

const { lastUploadBatch } = schema;

/**
 * How long a scan can take: the 300 seconds its function is allowed, and a
 * little over. One that is under way for longer was cut off, which counts as
 * failed ({@link readScanLog}).
 */
export const SCAN_CEILING_MS = 6 * 60 * 1000;

/** As long as the browser keeps the photo to try again with. */
const KEPT_MS = 7 * 24 * 60 * 60 * 1000;

type RunningScan = { hash: string; at: number; filename: string };

export type FailedScan = {
	/** Of the file, which is what names a scan. */
	hash: string;
	/** When it failed, in Unix milliseconds. */
	at: number;
	filename: string;
	message: string;
	reason: IngestFailureReason;
	fix: IngestFix;
};

/** The entries of a list from after `since`, without the one of `hash`. */
function others(
	column: typeof lastUploadBatch.ok | typeof lastUploadBatch.failed,
	hash: string,
	since: number,
): SQL {
	return sql`(select json_group_array(json(entry.value)) from json_each(${column}) as entry where json_extract(entry.value, '$.hash') <> ${hash} and json_extract(entry.value, '$.at') > ${since})`;
}

const isRunning = (hash: string, now: number): SQL =>
	sql`exists (select 1 from json_each(${lastUploadBatch.ok}) as entry where json_extract(entry.value, '$.hash') = ${hash} and json_extract(entry.value, '$.at') > ${now - SCAN_CEILING_MS})`;

const withEntry = (list: SQL, entry: RunningScan | FailedScan): SQL =>
	sql`json_insert(${list}, '$[#]', json(${JSON.stringify(entry)}))`;

/**
 * Notes that a scan starts, and forgets that an earlier one of the same file
 * failed. False when that file is being read already: a second tab, or a phone
 * that sends it again because it never heard the first answer.
 */
export async function noteScanStarted(
	userId: string,
	{ hash, filename }: { hash: string; filename: string },
	now: number = Date.now(),
): Promise<boolean> {
	const entry: RunningScan = { hash, at: now, filename };
	const { ok, failed } = lastUploadBatch;
	const started = await db
		.insert(lastUploadBatch)
		.values({
			userId,
			createdAt: new Date(now),
			ok: [entry],
			failed: [],
			version: randomUUID(),
		})
		.onConflictDoUpdate({
			target: lastUploadBatch.userId,
			set: {
				ok: withEntry(others(ok, hash, now - KEPT_MS), entry),
				failed: others(failed, hash, now - KEPT_MS),
			},
			setWhere: sql`not ${isRunning(hash, now)}`,
		})
		.returning({ userId: lastUploadBatch.userId });
	return started.length > 0;
}

/** Notes that a scan is over, and why it failed if it did. */
export async function noteScanEnded(
	userId: string,
	hash: string,
	failure?: Omit<FailedScan, "hash" | "at">,
	now: number = Date.now(),
): Promise<void> {
	const { ok, failed } = lastUploadBatch;
	const earlier = others(failed, hash, now - KEPT_MS);
	await db
		.update(lastUploadBatch)
		.set({
			ok: others(ok, hash, now - KEPT_MS),
			failed: failure
				? withEntry(earlier, { ...failure, hash, at: now })
				: earlier,
		})
		.where(eq(lastUploadBatch.userId, userId));
}

/** Forgets that a file couldn't be read, once its photo is removed. */
export async function forgetFailedScan(
	userId: string,
	hash: string,
	now: number = Date.now(),
): Promise<void> {
	const { ok, failed } = lastUploadBatch;
	await db
		.update(lastUploadBatch)
		.set({
			// One that was cut off is still among the ones under way.
			ok: sql`case when ${isRunning(hash, now)} then ${ok} else ${others(ok, hash, now - KEPT_MS)} end`,
			failed: others(failed, hash, now - KEPT_MS),
		})
		.where(eq(lastUploadBatch.userId, userId));
}

/** The files being read, by their hash, and the scans that failed. */
export async function readScanLog(
	userId: string,
	now: number = Date.now(),
): Promise<{ running: string[]; failed: FailedScan[] }> {
	const row = await db.query.lastUploadBatch.findFirst({
		columns: { ok: true, failed: true },
		where: eq(lastUploadBatch.userId, userId),
	});
	if (!row) return { running: [], failed: [] };
	// Written above, and opaque JSON to the driver. Entries from before have
	// neither a hash nor a time.
	const isKept = <T extends { hash: string; at: number }>(
		entry: Partial<T>,
	): entry is T => entry.hash !== undefined && (entry.at ?? 0) > now - KEPT_MS;
	const started = (row.ok as Partial<RunningScan>[]).filter(
		isKept<RunningScan>,
	);
	const failed = (row.failed as Partial<FailedScan>[]).filter(
		isKept<FailedScan>,
	);
	const isCutOff = ({ at }: RunningScan) => at <= now - SCAN_CEILING_MS;
	return {
		running: started.filter((scan) => !isCutOff(scan)).map(({ hash }) => hash),
		failed: [
			...failed,
			...started.filter(isCutOff).map(
				(scan): FailedScan => ({
					...scan,
					message: "Couldn't finish reading this photo. Try again.",
					reason: "transient",
					fix: "retry",
				}),
			),
		],
	};
}
