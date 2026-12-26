/**
 * The files picked on /upload, kept in this browser until they are handed to a
 * scan — so a reload brings them back.
 *
 * A picked `File` lives only as long as the page. A refresh used to empty the
 * list, and so did iOS, which reloads a background tab on its own to free
 * memory. A photo taken through the file picker isn't in the camera roll
 * either, so losing it here meant losing it for good.
 *
 * IndexedDB because it holds binary data; `sessionStorage` caps out far below
 * one photo. The bytes are stored rather than the `File`, which older Safari
 * versions fail to store.
 *
 * Everything here is best effort: when the browser refuses (storage full or
 * switched off), picking and scanning work exactly as they would without it.
 */

const DB_NAME = "receipts-scanner-uploads";
const STORE = "files";

/** How long an unscanned file is worth bringing back. */
export const SAVED_FILE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * How long a sent file may still be with the server: the 300s its function is
 * allowed, and a little over. Until then it isn't offered again, as scanning it
 * twice would spend two scans; after that, a scan that never landed is one the
 * user can repeat.
 */
export const SCAN_CEILING_MS = 6 * 60 * 1000;

export type SavedUploadFile = {
	/** The row's key on /upload, and this record's. */
	key: string;
	userId: string;
	/** When it was picked, plus its place in that pick — so it also sorts. */
	savedAt: number;
	/** When it was handed to a scan whose answer hasn't arrived. */
	sentAt?: number;
	name: string;
	type: string;
	lastModified: number;
	bytes: ArrayBuffer;
};

/**
 * Splits what is stored into what to bring back for this user, in the order it
 * was picked; what a scan may still be reading; and what to delete: another
 * account's files on a shared browser, and anything past
 * {@link SAVED_FILE_TTL_MS}.
 */
export function sortSavedFiles<
	T extends Pick<SavedUploadFile, "key" | "userId" | "savedAt" | "sentAt">,
>(
	records: readonly T[],
	userId: string,
	now: number,
): { restore: T[]; scanning: T[]; expired: string[] } {
	const isCurrent = (record: T) =>
		record.userId === userId && now - record.savedAt < SAVED_FILE_TTL_MS;
	const isScanning = (record: T) =>
		record.sentAt !== undefined && now - record.sentAt < SCAN_CEILING_MS;
	const current = records.filter(isCurrent);
	return {
		restore: current
			.filter((record) => !isScanning(record))
			.sort((a, b) => a.savedAt - b.savedAt),
		scanning: current.filter(isScanning),
		expired: records
			.filter((record) => !isCurrent(record))
			.map((record) => record.key),
	};
}

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(STORE, { keyPath: "key" });
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

/** Runs `work` in one transaction and resolves once it has committed. */
async function withStore<T>(
	mode: IDBTransactionMode,
	work: (store: IDBObjectStore) => IDBRequest<T> | undefined,
): Promise<T | undefined> {
	const db = await openDb();
	try {
		return await new Promise((resolve, reject) => {
			const transaction = db.transaction(STORE, mode);
			const request = work(transaction.objectStore(STORE));
			transaction.oncomplete = () => resolve(request?.result);
			transaction.onerror = () => reject(transaction.error);
			transaction.onabort = () => reject(transaction.error);
		});
	} finally {
		db.close();
	}
}

/**
 * One operation at a time, in the order they were asked for. Saving reads the
 * whole file first, so without this a quick Remove would finish before the save
 * it cancels, and the file would come back on the next reload.
 */
let last: Promise<unknown> = Promise.resolve();

function enqueue<T>(work: () => Promise<T>, fallback: T): Promise<T> {
	const result = last.then(work).catch((error: unknown) => {
		console.warn("Couldn't use this browser's storage for picked files", error);
		return fallback;
	});
	last = result;
	return result;
}

export function saveUploadFiles(
	userId: string,
	rows: readonly { key: string; file: File }[],
): Promise<void> {
	const pickedAt = Date.now();
	return enqueue(async () => {
		for (const [index, { key, file }] of rows.entries()) {
			const record: SavedUploadFile = {
				key,
				userId,
				savedAt: pickedAt + index,
				name: file.name,
				type: file.type,
				lastModified: file.lastModified,
				bytes: await file.arrayBuffer(),
			};
			await withStore("readwrite", (store) => {
				store.put(record);
				return undefined;
			});
		}
	}, undefined);
}

/**
 * The files still waiting from before a reload, oldest pick first, and whether
 * a scan that was running then may still be.
 */
export function loadUploadFiles(
	userId: string,
): Promise<{ files: { key: string; file: File }[]; scanRunning: boolean }> {
	return enqueue(
		async () => {
			const records = await withStore<SavedUploadFile[]>("readonly", (store) =>
				store.getAll(),
			);
			const { restore, scanning, expired } = sortSavedFiles(
				records ?? [],
				userId,
				Date.now(),
			);
			if (expired.length > 0) await deleteKeys(expired);
			return {
				files: restore.map(({ key, bytes, name, type, lastModified }) => ({
					key,
					file: new File([bytes], name, { type, lastModified }),
				})),
				scanRunning: scanning.length > 0,
			};
		},
		{ files: [], scanRunning: false },
	);
}

function deleteKeys(keys: readonly string[]) {
	return withStore("readwrite", (store) => {
		for (const key of keys) store.delete(key);
		return undefined;
	});
}

export function forgetUploadFiles(keys: readonly string[]): Promise<void> {
	return enqueue(async () => {
		if (keys.length > 0) await deleteKeys(keys);
	}, undefined);
}

/**
 * The files the scan running from this page was sent with. In memory, so a
 * reload forgets it — and leaves those files marked as sent, with nobody here
 * to hear the answer.
 */
let inFlight: readonly string[] = [];

/** Handing files to a scan: they stay stored, marked, until it is answered. */
export function markUploadFilesSent(keys: readonly string[]): Promise<void> {
	inFlight = keys;
	return updateSentAt(keys, Date.now());
}

/**
 * The server answered the running scan, so its files are no longer this
 * browser's to keep — unless it turned them all away unread (`refused`: the
 * daily limit, or a session that ended), when they are simply unsent again.
 */
export function settleSentUploadFiles(refused: boolean): Promise<void> {
	const keys = inFlight;
	inFlight = [];
	return refused ? updateSentAt(keys, undefined) : forgetUploadFiles(keys);
}

function updateSentAt(
	keys: readonly string[],
	sentAt: number | undefined,
): Promise<void> {
	return enqueue(async () => {
		await withStore("readwrite", (store) => {
			for (const key of keys) {
				const request: IDBRequest<SavedUploadFile | undefined> = store.get(key);
				request.onsuccess = () => {
					if (request.result) store.put({ ...request.result, sentAt });
				};
			}
			return undefined;
		});
	}, undefined);
}

/** Sign-out: nothing of this account's stays behind in the browser. */
export function forgetAllUploadFiles(): Promise<void> {
	return enqueue(async () => {
		await withStore("readwrite", (store) => store.clear());
	}, undefined);
}
