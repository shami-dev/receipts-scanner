import {
	preflightReceipt,
	readReceiptFile,
	uploadErrorMessage,
	uploadToCloudinary,
} from "~/lib/cloudinary-upload.client";
import { NOT_SUPPORTED_MESSAGE } from "~/lib/file-type";
import type { IngestFailureReason } from "~/lib/receipt-ingest.server";
import {
	ACCEPTED_EXTENSIONS,
	ACCEPTED_MIME_TYPES,
	FILE_TOO_LARGE_MESSAGE,
	MAX_AT_ONCE,
	MAX_FILE_SIZE_BYTES,
} from "~/lib/receipt-upload";
import type { PreflightResponse } from "~/lib/receipt-upload-schema";
import {
	forgetAllUploadFiles,
	forgetUploadFiles,
	listUnsentFiles,
	loadUploadFiles,
	markUploadFile,
	type RestoredFile,
	saveUploadFiles,
} from "~/lib/saved-upload-files";
import type { FailedScan } from "~/lib/scan-log.server";
import { MAX_ASKED, type ScanProgress } from "~/lib/scan-progress";
import { askScans, forgetScan, startScan } from "~/lib/scan-requests.client";
import type { ReviewTicket } from "~/lib/to-review-rows";

/**
 * The photos on `/upload`, from being picked to being read.
 *
 * Each goes its own way: checked against what the account has, uploaded, read,
 * and then a ticket like the ones on To review. At most {@link MAX_AT_ONCE} are
 * on their way at once, and the rest wait in line.
 *
 * It lives beside the page and not in it, so photos go on uploading while the
 * user looks at another page of the app. Once a scan has started it is the
 * server's, and this only asks how it is doing, while the page is there to show
 * it. So the page can also be reloaded or closed then. Closed before that, it
 * picks up where it was when it is opened again.
 */

export type SavedReceipt = NonNullable<PreflightResponse["matchedReceipt"]>;

export type PhotoStage =
	/** Waits for one of the others to be done. */
	| { kind: "line"; replaces?: string }
	/**
	 * Being checked and uploaded. Closing the page stops it until `/upload` is
	 * opened again. Once it is `isSent`, its scan is being asked for and can't be
	 * called off.
	 */
	| { kind: "sending"; isSent?: boolean }
	/** Being read, by the server. */
	| { kind: "reading"; replaces?: string }
	| {
			kind: "ready";
			ticket: ReviewTicket;
			/** It was read before today and has been waiting since: no scan spent. */
			wasWaiting: boolean;
	  }
	/** This very file is a saved receipt already. */
	| { kind: "twin"; receipt: SavedReceipt }
	/** It was read, or looked at, and nothing came of it. */
	| {
			kind: "failed";
			reason: IngestFailureReason;
			message: string;
			/** The same photo is worth another try, which spends another scan. */
			canRetry: boolean;
	  }
	/** It never got there. `isOffline` when the connection is why. */
	| { kind: "lost"; message: string; isOffline: boolean }
	/** No scans left today, so it stays in the browser. */
	| { kind: "late" };

export interface Photo {
	/** Its record's in this browser. */
	key: string;
	/** Short, and safe in an address: `#see-photo-3`. */
	id: string;
	name: string;
	isPdf: boolean;
	/** Null for one that failed, of which only the server has a note. */
	file: File | null;
	/** A picture of it, where the browser may be able to draw one. */
	url: string | null;
	hash?: string;
	stage: PhotoStage;
}

type StageKind = PhotoStage["kind"];

/** A receipt takes about 20 seconds to read, so this keeps up without fuss. */
const POLL_MS = 3_000;
const OFFLINE_MESSAGE = "Check your connection.";
const NONE: readonly Photo[] = [];

/** Whether a photo is over and done with, for the same one to take its place. */
const GAVE_UP: readonly StageKind[] = ["failed", "lost", "late"];

const isPdfFile = (file: File) =>
	file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** Why a file can't be sent at all, as far as its name and size say. */
function refusal(file: File): PhotoStage | null {
	// A hint, not a check: the format is decided on the file's bytes, here and
	// again on the server.
	const looksSupported =
		ACCEPTED_MIME_TYPES.includes(file.type) ||
		ACCEPTED_EXTENSIONS.some((extension) =>
			file.name.toLowerCase().endsWith(extension),
		);
	if (!looksSupported) return refused("unsupported", NOT_SUPPORTED_MESSAGE);
	return file.size > MAX_FILE_SIZE_BYTES
		? refused("too-large", FILE_TOO_LARGE_MESSAGE)
		: null;
}

const refused = (reason: IngestFailureReason, message: string): PhotoStage => ({
	kind: "failed",
	reason,
	message,
	canRetry: false,
});

const failedStage = ({ reason, message, fix }: FailedScan): PhotoStage => ({
	kind: "failed",
	reason,
	message,
	canRetry: fix === "retry",
});

export function createUploadQueue() {
	let userId: string | null = null;
	let photos = NONE;
	let scansLeft = Number.POSITIVE_INFINITY;
	/** The photo that the next one picked takes the place of. */
	let replacing: string | null = null;
	let lastId = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const listeners = new Set<() => void>();
	/** Stops the upload of a photo that is removed. */
	const uploads = new Map<string, AbortController>();

	const find = (key: string) => photos.find((photo) => photo.key === key);
	const count = (...kinds: StageKind[]) =>
		photos.filter(({ stage }) => kinds.includes(stage.kind)).length;

	function change(next: readonly Photo[]) {
		photos = next;
		for (const listener of listeners) listener();
	}
	function patch(key: string, values: Partial<Photo>) {
		change(
			photos.map((photo) =>
				photo.key === key ? { ...photo, ...values } : photo,
			),
		);
	}
	const move = (key: string, stage: PhotoStage) => patch(key, { stage });
	function moveAll(from: "line" | "late", to: "line" | "late") {
		if (count(from) === 0) return;
		change(
			photos.map((photo) =>
				photo.stage.kind === from ? { ...photo, stage: { kind: to } } : photo,
			),
		);
	}

	function toPhoto(
		{ key, file, hash }: Pick<RestoredFile, "key" | "file" | "hash">,
		stage: PhotoStage,
	): Photo {
		lastId += 1;
		const isPdf = isPdfFile(file);
		return {
			key,
			id: `photo-${lastId}`,
			name: file.name,
			isPdf,
			file,
			url: isPdf ? null : URL.createObjectURL(file),
			hash,
			stage,
		};
	}

	/** Takes photos off the page, whatever becomes of their files. */
	function drop(keys: readonly string[]) {
		for (const key of keys) {
			uploads.get(key)?.abort();
			const url = find(key)?.url;
			if (url) URL.revokeObjectURL(url);
		}
		change(photos.filter(({ key }) => !keys.includes(key)));
	}

	/** Sends the next in line, as far as there is room and there are scans. */
	function pump() {
		for (;;) {
			const next = photos.find(({ stage }) => stage.kind === "line");
			const sending = count("sending");
			if (!next || sending + count("reading") >= MAX_AT_ONCE) return;
			if (scansLeft - sending <= 0) {
				// One of those being sent may turn out to need no scan.
				if (sending === 0) moveAll("line", "late");
				return;
			}
			void send(next);
		}
	}

	async function send({ key, file, stage }: Photo) {
		if (!file) return;
		const user = userId;
		const replaces = stage.kind === "line" ? stage.replaces : undefined;
		const stop = new AbortController();
		uploads.set(key, stop);
		// Removed meanwhile, or signed out.
		const isGone = () => stop.signal.aborted || find(key) === undefined;
		move(key, { kind: "sending" });
		try {
			const { hash, fileType } = await readReceiptFile(file);
			if (isGone()) return;
			if (!fileType) {
				void forgetUploadFiles([key]);
				move(key, refused("unsupported", NOT_SUPPORTED_MESSAGE));
				return;
			}
			const same = photos.filter(
				(photo) => photo.hash === hash && photo.key !== key,
			);
			if (same.some((photo) => !GAVE_UP.includes(photo.stage.kind))) {
				// The same photo twice in one pick, or picked again while it is read.
				remove(key);
				return;
			}
			for (const { key: earlier } of same) {
				void forgetUploadFiles([earlier]);
				drop([earlier]);
			}
			patch(key, { hash });

			const check = await preflightReceipt(hash, fileType);
			if (isGone()) return;
			// Another tab signed out and someone else in: stored files are named for
			// their account. Nothing of this one's may reach theirs.
			if (!check.publicId.includes(`/${user}/`)) {
				leave();
				return;
			}
			if (check.matchedReceipt) {
				void forgetUploadFiles([key]);
				move(key, { kind: "twin", receipt: check.matchedReceipt });
				return;
			}
			if (check.resumable && !replaces) {
				const ticket = (await askScans([hash]))?.read[0]?.ticket;
				if (isGone()) return;
				if (!ticket) throw new TypeError("No answer about an open review");
				void forgetUploadFiles([key]);
				move(key, { kind: "ready", ticket, wasWaiting: true });
				return;
			}
			if (check.upload) {
				await uploadToCloudinary(file, check.upload, stop.signal);
				if (isGone()) return;
			}

			move(key, { kind: "sending", isSent: true });
			// Before the answer, which a page that is closed now never hears. If this
			// scan fails, it is known by its hash then and not read again unasked.
			void markUploadFile(key, { hash });
			const start = await startScan({
				hash,
				fileType,
				filename: file.name || "receipt",
				...(check.resumable && { discardPending: true }),
			});
			if (start.kind === "none-left") {
				scansLeft = 0;
				move(key, { kind: "late" });
				return;
			}
			if (start.scansLeft !== undefined) scansLeft = start.scansLeft;
			void markUploadFile(key, { hash, sentAt: Date.now() });
			move(key, { kind: "reading", replaces: check.resumable?.token });
			follow();
		} catch (error) {
			if (isGone()) return;
			// What `fetch` throws without a connection, in any browser.
			const isOffline = error instanceof TypeError;
			move(key, {
				kind: "lost",
				isOffline,
				message: isOffline
					? OFFLINE_MESSAGE
					: uploadErrorMessage(error, "Try again."),
			});
		} finally {
			if (uploads.get(key) === stop) uploads.delete(key);
			pump();
		}
	}

	/**
	 * Asks how the photos being read are doing, for as long as someone looks, or
	 * others wait for them to be done.
	 */
	function follow() {
		if (timer !== undefined) return;
		if (listeners.size === 0 && count("line") === 0) return;
		if (count("reading") === 0) return;
		timer = setTimeout(async () => {
			const asked = photos
				.filter(({ stage }) => stage.kind === "reading")
				.slice(0, MAX_ASKED);
			if (document.visibilityState === "visible" && asked.length > 0) {
				const progress = await askScans(
					asked.flatMap(({ hash }) => hash ?? []),
				);
				if (progress) for (const photo of asked) hear(photo, progress);
			}
			timer = undefined;
			pump();
			follow();
		}, POLL_MS);
	}

	function hear({ key, hash }: Photo, { read, running, failed }: ScanProgress) {
		const stage = find(key)?.stage;
		if (stage?.kind !== "reading") return;
		const ticket = read.find((scan) => scan.hash === hash)?.ticket;
		// Until it is dropped, the review it takes the place of is still there.
		if (ticket && ticket.token !== stage.replaces) {
			void forgetUploadFiles([key]);
			move(key, { kind: "ready", ticket, wasWaiting: false });
			return;
		}
		const failure = failed.find((scan) => scan.hash === hash);
		if (failure) {
			void markUploadFile(key, { hash, failed: true });
			move(key, failedStage(failure));
			return;
		}
		if (hash && running.includes(hash)) return;
		// It was read, and its review saved or discarded since.
		void forgetUploadFiles([key]);
		drop([key]);
	}

	function leave() {
		drop(photos.map(({ key }) => key));
		userId = null;
		replacing = null;
	}

	/** Takes a photo off the page for good. */
	function remove(key: string) {
		const photo = find(key);
		if (!photo) return;
		if (photo.stage.kind === "failed" && photo.hash) {
			void forgetScan(photo.hash);
		}
		void forgetUploadFiles([key]);
		drop([key]);
		pump();
	}

	/**
	 * Where a file from an earlier visit stands. One that was sent is followed as
	 * if the page had never closed: the server knows how it went, however long
	 * ago it was. One that wasn't goes on its way again, as it was picked to be.
	 */
	function restoredStage(
		{ hash, sentAt }: RestoredFile,
		failure: FailedScan | undefined,
	): PhotoStage {
		if (failure) return failedStage(failure);
		if (hash && sentAt) return { kind: "reading" };
		return { kind: "line" };
	}

	return {
		subscribe(listener: () => void) {
			listeners.add(listener);
			follow();
			return () => {
				listeners.delete(listener);
			};
		},
		snapshot: () => photos,

		/**
		 * Whether loading the site anew would cut off an upload, or, with the page
		 * open, take the photos off it that are done.
		 */
		wouldMiss: (isOnPage: boolean): boolean =>
			isOnPage ? photos.length > 0 : count("line", "sending") > 0,

		/**
		 * The page opens. What is ready waits on To review and starts nothing here
		 * any more, and what an earlier visit left in this browser comes back.
		 */
		async open(user: string, failures: readonly FailedScan[]) {
			if (user !== userId) {
				drop(photos.map(({ key }) => key));
				userId = user;
			}
			drop(
				photos.flatMap(({ key, stage }) =>
					stage.kind === "ready" || stage.kind === "twin" ? key : [],
				),
			);
			const files = await loadUploadFiles(user);
			if (user !== userId) return;
			const isListed = (hash: string | undefined) =>
				photos.some((photo) => hash !== undefined && photo.hash === hash);
			const failureOf = (hash: string | undefined) =>
				failures.find((failure) => failure.hash === hash);

			const restored = files
				.filter(({ key, hash }) => !find(key) && !isListed(hash))
				.map((file) =>
					toPhoto(file, restoredStage(file, failureOf(file.hash))),
				);
			// Failed on another device, or in a browser that keeps no files.
			const noted = failures.filter(
				({ hash }) =>
					!isListed(hash) && !restored.some((photo) => photo.hash === hash),
			);
			if (restored.length + noted.length === 0) return;
			change([
				...noted.map((failure): Photo => {
					lastId += 1;
					return {
						key: `failed-${failure.hash}`,
						id: `photo-${lastId}`,
						name: failure.filename,
						isPdf: /\.pdf$/i.test(failure.filename),
						file: null,
						url: null,
						hash: failure.hash,
						stage: failedStage(failure),
					};
				}),
				...restored,
				...photos,
			]);
			pump();
			follow();
		},

		/** How many scans are left today, as of the page's last load. */
		allow(left: number) {
			scansLeft = left;
			if (left > 0) moveAll("late", "line");
			pump();
		},

		/** Adds picked files, which go on their way at once. */
		add(files: readonly File[]) {
			if (!userId) return;
			const fresh = files.filter(
				(file) =>
					!photos.some(
						({ file: listed, stage }) =>
							!GAVE_UP.includes(stage.kind) &&
							listed?.name === file.name &&
							listed.size === file.size &&
							listed.lastModified === file.lastModified,
					),
			);
			if (fresh.length === 0) return;
			const added = fresh.map((file) =>
				toPhoto(
					{ key: crypto.randomUUID(), file },
					refusal(file) ?? { kind: "line" },
				),
			);
			if (replacing) remove(replacing);
			replacing = null;
			change([...photos, ...added]);
			void saveUploadFiles(
				userId,
				added.flatMap(({ key, file, stage }) =>
					file && stage.kind === "line" ? { key, file } : [],
				),
			);
			pump();
		},

		/** The next photo picked is a better one of this receipt, or of none. */
		replaceWithNext(key: string | null) {
			replacing = key;
		},

		/** Sends one again, or for the first time. */
		send(key: string) {
			if (!find(key)?.file) return;
			move(key, { kind: "line" });
			pump();
		},

		/** Has everything read once more that is worth it. */
		sendFailed() {
			for (const { key, file, stage } of photos) {
				if (file && stage.kind === "failed" && stage.canRetry) {
					move(key, { kind: "line" });
				}
			}
			pump();
		},

		/** Sends what didn't get there again, or only what the connection lost. */
		sendLost({ onlyOffline = false } = {}) {
			const lost = photos.filter(
				({ stage }) =>
					stage.kind === "lost" && (stage.isOffline || !onlyOffline),
			);
			if (lost.length === 0) return;
			for (const { key } of lost) move(key, { kind: "line" });
			pump();
		},

		/** Reads one that has been waiting anew, in place of what it says now. */
		readAgain(key: string) {
			const photo = find(key);
			if (!userId || !photo?.file || photo.stage.kind !== "ready") return;
			// Its review goes once this starts, so the photo is kept again until
			// there is a new one.
			void saveUploadFiles(userId, [{ key, file: photo.file }]);
			move(key, { kind: "line", replaces: photo.stage.ticket.token });
			pump();
		},

		remove,

		/** Takes everything off the page, once nothing is on its way any more. */
		clear() {
			for (const { key } of photos) remove(key);
		},

		/** How many photos of an earlier visit still wait to be uploaded. */
		async countLeft(user: string): Promise<number> {
			const kept = await listUnsentFiles(user);
			const isOnItsWay = (key: string) =>
				["line", "sending", "reading"].includes(find(key)?.stage.kind ?? "");
			return kept.filter((key) => !isOnItsWay(key)).length;
		},

		/** Signed out: nothing of this account's stays in the browser. */
		close() {
			void forgetAllUploadFiles();
			leave();
		},
	};
}

/** The one of this browser tab. Nothing is ever added to it on the server. */
export const uploadQueue = createUploadQueue();
