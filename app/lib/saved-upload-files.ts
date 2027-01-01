/**
 * The files picked for `/upload`, kept in this browser until they are read — so
 * a reload brings them back.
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

/** What a file is waiting for, beyond being uploaded. */
export type SavedFileMark = {
	/** Of its bytes, once they were read: what the server knows it by. */
	hash?: string;
	/** When its scan started. It is the server's to report on since. */
	sentAt?: number;
	/** The scan failed. It is only kept to try again with. */
	failed?: boolean;
};

export type SavedUploadFile = SavedFileMark & {
	/** The photo's key on /upload, and this record's. */
	key: string;
	userId: string;
	/** When it was picked, plus its place in that pick — so it also sorts. */
	savedAt: number;
	name: string;
	type: string;
	lastModified: number;
	bytes: ArrayBuffer;
};

export type RestoredFile = SavedFileMark & { key: string; file: File };

const isPastKeeping = (savedAt: number, now: number): boolean =>
	now - savedAt >= SAVED_FILE_TTL_MS;

/**
 * Splits what is stored into this user's files, in the order they were picked,
 * and what to delete: another account's files on a shared browser, and anything
 * past {@link SAVED_FILE_TTL_MS}.
 */
export function sortSavedFiles<
	T extends Pick<SavedUploadFile, "key" | "userId" | "savedAt">,
>(
	records: readonly T[],
	userId: string,
	now: number,
): { current: T[]; expired: string[] } {
	const isCurrent = (record: T) =>
		record.userId === userId && !isPastKeeping(record.savedAt, now);
	return {
		current: records.filter(isCurrent).sort((a, b) => a.savedAt - b.savedAt),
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
	picked: readonly { key: string; file: File }[],
): Promise<void> {
	const pickedAt = Date.now();
	return enqueue(async () => {
		for (const [index, { key, file }] of picked.entries()) {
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

const readAll = async () =>
	(await withStore<SavedUploadFile[]>("readonly", (store) => store.getAll())) ??
	[];

/** The user's files from before a reload, oldest pick first. */
export function loadUploadFiles(userId: string): Promise<RestoredFile[]> {
	return enqueue(async () => {
		const { current, expired } = sortSavedFiles(
			await readAll(),
			userId,
			Date.now(),
		);
		if (expired.length > 0) await deleteKeys(expired);
		return current.map(
			({ key, bytes, name, type, lastModified, hash, sentAt, failed }) => ({
				key,
				file: new File([bytes], name, { type, lastModified }),
				hash,
				sentAt,
				failed,
			}),
		);
	}, []);
}

/**
 * Deletes what is past {@link SAVED_FILE_TTL_MS}, whoever picked it. `/privacy`
 * says so, and not everyone with a file left opens /upload again.
 */
export function forgetOldUploadFiles(): Promise<void> {
	return enqueue(async () => {
		const old = (await readAll())
			.filter(({ savedAt }) => isPastKeeping(savedAt, Date.now()))
			.map(({ key }) => key);
		if (old.length > 0) await deleteKeys(old);
	}, undefined);
}

/** The keys of the user's files that still wait to be uploaded. */
export function listUnsentFiles(userId: string): Promise<string[]> {
	return enqueue(async () => {
		const { current } = sortSavedFiles(await readAll(), userId, Date.now());
		return current
			.filter(({ sentAt, failed }) => !sentAt && !failed)
			.map(({ key }) => key);
	}, []);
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

/** Notes how far a file has got. Replaces what was noted before. */
export function markUploadFile(
	key: string,
	{ hash, sentAt, failed }: SavedFileMark,
): Promise<void> {
	return enqueue(async () => {
		await withStore("readwrite", (store) => {
			const request: IDBRequest<SavedUploadFile | undefined> = store.get(key);
			request.onsuccess = () => {
				if (request.result) {
					store.put({ ...request.result, hash, sentAt, failed });
				}
			};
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
