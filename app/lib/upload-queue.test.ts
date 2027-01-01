import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FailedScan } from "~/lib/scan-log.server";
import type { ScanProgress } from "~/lib/scan-progress";
import type { ReviewTicket } from "~/lib/to-review-rows";

/**
 * The server and the browser's storage are doubles here. A file's content is
 * its hash, so two files with the same text are the same photo.
 */
const mocks = vi.hoisted(() => ({
	preflight: vi.fn(),
	upload: vi.fn(),
	startScan: vi.fn(),
	askScans: vi.fn(),
	forgetScan: vi.fn(async () => undefined),
	load: vi.fn(),
	listUnsent: vi.fn(),
	save: vi.fn(async () => undefined),
	forget: vi.fn(async () => undefined),
	forgetAll: vi.fn(async () => undefined),
	mark: vi.fn(async () => undefined),
}));

vi.mock("~/lib/cloudinary-upload.client", () => ({
	readReceiptFile: async (file: File) => {
		const hash = await file.text();
		return { hash, fileType: hash === "text" ? null : "jpeg" };
	},
	preflightReceipt: mocks.preflight,
	uploadToCloudinary: mocks.upload,
	uploadErrorMessage: (error: Error) => error.message,
}));
vi.mock("~/lib/scan-requests.client", () => ({
	startScan: mocks.startScan,
	askScans: mocks.askScans,
	forgetScan: mocks.forgetScan,
}));
vi.mock("~/lib/saved-upload-files", () => ({
	loadUploadFiles: mocks.load,
	listUnsentFiles: mocks.listUnsent,
	saveUploadFiles: mocks.save,
	forgetUploadFiles: mocks.forget,
	forgetAllUploadFiles: mocks.forgetAll,
	markUploadFile: mocks.mark,
}));

const { createUploadQueue } = await import("./upload-queue");

const photo = (hash: string, name = `${hash}.jpg`) =>
	new File([hash], name, { type: "image/jpeg", lastModified: 1 });
const photos = (...hashes: string[]) => hashes.map((hash) => photo(hash));

/** The server names the file for the account that asks. */
const checked = { publicId: "receipts/user-1/hash", duplicate: false };

const ticket = (token: string): ReviewTicket => ({
	token,
	store: "Larkmoor Market",
	transactionDate: "2026-12-30T00:00:00.000Z",
	day: "30 Dec",
	total: "€18.40",
	itemCount: 6,
	pictures: [],
	morePictures: 0,
	status: { kind: "ready", label: "Totals match" },
	emailedFrom: null,
});
const failure = (hash: string, values?: Partial<FailedScan>): FailedScan => ({
	hash,
	at: 1,
	filename: `${hash}.jpg`,
	message: "Couldn't read it.",
	reason: "transient",
	fix: "retry",
	...values,
});

/** What the server knows, for `askScans`. */
let server: ScanProgress;
let queue: ReturnType<typeof createUploadQueue>;
let leave: () => void;

const stages = () =>
	queue.snapshot().map(({ name, stage }) => `${name[0]} ${stage.kind}`);
const keyOf = (hash: string) => {
	const found = queue.snapshot().find(({ name }) => name[0] === hash);
	if (!found) throw new Error(`No photo ${hash}`);
	return found.key;
};
/** Lets everything that waits on nothing but promises happen. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const poll = () => vi.advanceTimersByTimeAsync(3_000);

async function open(scansLeft = 50, failures: FailedScan[] = []) {
	queue.allow(scansLeft);
	await queue.open("user-1", failures);
	await settle();
}

beforeEach(async () => {
	vi.clearAllMocks();
	vi.useFakeTimers();
	vi.stubGlobal("document", { visibilityState: "visible" });
	vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
	vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
	server = { read: [], running: [], failed: [] };
	mocks.load.mockResolvedValue([]);
	mocks.preflight.mockResolvedValue({ ...checked, upload: {} });
	mocks.upload.mockResolvedValue("");
	mocks.startScan.mockImplementation(async ({ hash }: { hash: string }) => {
		server.running.push(hash);
		return { kind: "started" };
	});
	mocks.askScans.mockImplementation(async () => server);
	queue = createUploadQueue();
	leave = queue.subscribe(() => undefined);
});
afterEach(() => {
	leave();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("a picked photo", () => {
	it("is uploaded, read and then has its ticket", async () => {
		await open();
		queue.add(photos("a"));
		expect(stages()).toEqual(["a sending"]);
		await settle();
		expect(stages()).toEqual(["a reading"]);
		expect(mocks.startScan).toHaveBeenCalledWith({
			hash: "a",
			fileType: "jpeg",
			filename: "a.jpg",
		});
		await poll();
		expect(stages()).toEqual(["a reading"]);

		server = {
			read: [{ hash: "a", ticket: ticket("t") }],
			running: [],
			failed: [],
		};
		await poll();
		expect(queue.snapshot()[0]?.stage).toEqual({
			kind: "ready",
			ticket: ticket("t"),
			wasWaiting: false,
		});
		expect(mocks.forget).toHaveBeenCalledWith([keyOf("a")]);
	});

	it("is ready on its own, before the others", async () => {
		await open();
		queue.add(photos("a", "b"));
		await settle();
		server = {
			read: [{ hash: "b", ticket: ticket("t") }],
			running: ["a"],
			failed: [],
		};
		await poll();
		expect(stages()).toEqual(["a reading", "b ready"]);
	});

	it("waits in line behind five others", async () => {
		await open();
		queue.add(photos("a", "b", "c", "d", "e", "f"));
		await settle();
		expect(mocks.startScan).toHaveBeenCalledTimes(5);
		expect(stages()[5]).toBe("f line");
		server = {
			read: [{ hash: "c", ticket: ticket("t") }],
			running: ["a", "b", "d", "e"],
			failed: [],
		};
		await poll();
		expect(stages()[5]).toBe("f reading");
	});

	it("gets its turn while another page is open, too", async () => {
		await open();
		queue.add(photos("a", "b", "c", "d", "e", "f"));
		await settle();
		leave();
		server = {
			read: [],
			running: ["b", "c", "d", "e"],
			failed: [failure("a")],
		};
		await poll();
		expect(stages()[5]).toBe("f reading");
	});

	it("would be missed by a reload until it is sent, on its page longer", async () => {
		await open();
		expect(queue.wouldMiss(true)).toBe(false);
		queue.add(photos("a"));
		expect(queue.wouldMiss(false)).toBe(true);
		await settle();
		expect(stages()).toEqual(["a reading"]);
		expect(queue.wouldMiss(false)).toBe(false);
		expect(queue.wouldMiss(true)).toBe(true);
	});

	it("goes no further once someone else is signed in", async () => {
		mocks.preflight.mockResolvedValue({
			...checked,
			publicId: "receipts/user-2/hash",
			upload: {},
		});
		await open();
		queue.add(photos("a", "b"));
		await settle();
		expect(stages()).toEqual([]);
		expect(mocks.upload).not.toHaveBeenCalled();
		expect(mocks.startScan).not.toHaveBeenCalled();
	});

	it("is listed once, however often it is picked", async () => {
		await open();
		queue.add([photo("a"), photo("a"), photo("a", "copy.jpg")]);
		await settle();
		expect(stages()).toEqual(["a reading"]);
		expect(mocks.startScan).toHaveBeenCalledOnce();
	});

	it("is refused where it stands when it can't be read at all", async () => {
		await open();
		queue.add([
			new File(["x"], "notes.txt", { type: "text/plain" }),
			// Named like a photo, and not one.
			photo("text"),
			photo("b"),
		]);
		await settle();
		expect(stages()).toEqual(["n failed", "t failed", "b reading"]);
		expect(queue.snapshot()[0]?.stage).toMatchObject({
			reason: "unsupported",
			canRetry: false,
		});
		expect(mocks.save).toHaveBeenCalledWith("user-1", [
			expect.objectContaining({ file: expect.any(File) }),
			expect.objectContaining({ file: expect.any(File) }),
		]);
	});

	it("shows the saved receipt it is already", async () => {
		mocks.preflight.mockResolvedValue({
			...checked,
			duplicate: true,
			matchedReceipt: { id: 7 },
		});
		await open();
		queue.add(photos("a"));
		await settle();
		expect(queue.snapshot()[0]?.stage).toEqual({
			kind: "twin",
			receipt: { id: 7 },
		});
		expect(mocks.startScan).not.toHaveBeenCalled();
	});

	it("stops uploading once removed", async () => {
		let signal: AbortSignal | undefined;
		mocks.upload.mockImplementation((_file, _ticket, given) => {
			signal = given;
			return new Promise(() => undefined);
		});
		await open();
		queue.add(photos("a"));
		await settle();
		queue.remove(keyOf("a"));
		expect(signal?.aborted).toBe(true);
		expect(stages()).toEqual([]);
	});
});

describe("a photo read before", () => {
	beforeEach(async () => {
		mocks.preflight.mockResolvedValue({
			...checked,
			resumable: { token: "old" },
		});
		server.read = [{ hash: "a", ticket: ticket("old") }];
		await open();
		queue.add(photos("a"));
		await settle();
	});

	it("shows its ticket and spends no scan", () => {
		expect(queue.snapshot()[0]?.stage).toMatchObject({
			kind: "ready",
			wasWaiting: true,
		});
		expect(mocks.startScan).not.toHaveBeenCalled();
	});

	it("is read anew when asked, and not done until the old one is replaced", async () => {
		queue.readAgain(keyOf("a"));
		await settle();
		expect(mocks.startScan).toHaveBeenCalledWith(
			expect.objectContaining({ hash: "a", discardPending: true }),
		);
		expect(mocks.upload).not.toHaveBeenCalled();
		// Kept again, as the review it had is gone from here on.
		expect(mocks.save).toHaveBeenLastCalledWith("user-1", [
			{ key: keyOf("a"), file: expect.any(File) },
		]);
		await poll();
		expect(stages()).toEqual(["a reading"]);
		server.read = [{ hash: "a", ticket: ticket("new") }];
		await poll();
		expect(queue.snapshot()[0]?.stage).toMatchObject({
			ticket: { token: "new" },
			wasWaiting: false,
		});
	});
});

describe("when a photo can't be read", () => {
	it("says why, and is read once more when asked", async () => {
		await open();
		queue.add(photos("a"));
		await settle();
		server = { read: [], running: [], failed: [failure("a")] };
		await poll();
		expect(queue.snapshot()[0]?.stage).toEqual({
			kind: "failed",
			reason: "transient",
			message: "Couldn't read it.",
			canRetry: true,
		});
		queue.send(keyOf("a"));
		await settle();
		expect(mocks.startScan).toHaveBeenCalledTimes(2);
		queue.remove(keyOf("a"));
		expect(mocks.forgetScan).not.toHaveBeenCalled();
	});

	it("is forgotten by the server too once removed", async () => {
		await open(50, [failure("a")]);
		expect(queue.snapshot()[0]).toMatchObject({ file: null, url: null });
		queue.remove(keyOf("a"));
		expect(mocks.forgetScan).toHaveBeenCalledWith("a");
	});

	it("makes room for a better photo of the receipt", async () => {
		await open(50, [failure("a"), failure("b")]);
		queue.replaceWithNext(keyOf("a"));
		queue.add(photos("c"));
		await settle();
		expect(stages()).toEqual(["b failed", "c reading"]);
		queue.add(photos("d"));
		await settle();
		expect(stages()).toEqual(["b failed", "c reading", "d reading"]);
	});
});

describe("without a connection", () => {
	it("keeps the photo and sends it once there is one", async () => {
		mocks.upload.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await open();
		queue.add(photos("a"));
		await settle();
		expect(queue.snapshot()[0]?.stage).toMatchObject({
			kind: "lost",
			isOffline: true,
		});
		expect(mocks.forget).not.toHaveBeenCalled();
		queue.sendLost({ onlyOffline: true });
		await settle();
		expect(stages()).toEqual(["a reading"]);
	});

	it("leaves one that failed for another reason to the user", async () => {
		mocks.upload.mockRejectedValueOnce(new Error("Couldn't upload it."));
		await open();
		queue.add(photos("a"));
		await settle();
		queue.sendLost({ onlyOffline: true });
		expect(queue.snapshot()[0]?.stage).toMatchObject({
			kind: "lost",
			message: "Couldn't upload it.",
		});
		queue.sendLost();
		await settle();
		expect(stages()).toEqual(["a reading"]);
	});

	it("doesn't take silence for an answer about a scan", async () => {
		await open();
		queue.add(photos("a"));
		await settle();
		mocks.askScans.mockResolvedValue(null);
		await poll();
		expect(stages()).toEqual(["a reading"]);
	});
});

describe("the daily limit", () => {
	it("reads what it can and keeps the rest", async () => {
		await open(2);
		mocks.startScan
			.mockResolvedValueOnce({ kind: "started", scansLeft: 1 })
			.mockResolvedValueOnce({ kind: "started", scansLeft: 0 });
		queue.add(photos("a", "b", "c", "d"));
		await settle();
		expect(stages()).toEqual(["a reading", "b reading", "c late", "d late"]);
		queue.allow(50);
		expect(stages().slice(2)).toEqual(["c sending", "d sending"]);
	});

	it("is what the server says it is", async () => {
		await open();
		mocks.startScan.mockResolvedValue({ kind: "none-left" });
		queue.add(photos("a"));
		await settle();
		expect(stages()).toEqual(["a late"]);
	});
});

describe("coming back", () => {
	const kept = (hash: string, values?: object) => ({
		key: `kept-${hash}`,
		file: photo(hash),
		...values,
	});

	it("brings back what was left, and uploads what wasn't", async () => {
		mocks.load.mockResolvedValue([
			kept("a"),
			kept("b", { hash: "b", sentAt: 1 }),
			kept("c", { hash: "c", failed: true }),
		]);
		server.running = ["b"];
		await open(50, [failure("c"), failure("d")]);
		expect(stages()).toEqual([
			"d failed",
			"a reading",
			"b reading",
			"c failed",
		]);
		await poll();
		expect(mocks.startScan).toHaveBeenCalledTimes(1);
	});

	it("doesn't read a photo again that failed while the page was closed", async () => {
		mocks.startScan.mockReturnValue(new Promise(() => undefined));
		await open();
		queue.add(photos("a"));
		await settle();
		expect(mocks.mark).toHaveBeenCalledWith(keyOf("a"), { hash: "a" });

		queue = createUploadQueue();
		mocks.load.mockResolvedValue([kept("a", { hash: "a" })]);
		await open(50, [failure("a")]);
		expect(stages()).toEqual(["a failed"]);
		expect(mocks.startScan).toHaveBeenCalledTimes(1);
	});

	it("keeps what was left until there are scans again", async () => {
		mocks.load.mockResolvedValue([kept("a"), kept("b")]);
		await open(0);
		expect(stages()).toEqual(["a late", "b late"]);
		expect(mocks.upload).not.toHaveBeenCalled();
		queue.allow(50);
		await settle();
		expect(stages()).toEqual(["a reading", "b reading"]);
	});

	it("uploads what was left a few at a time", async () => {
		mocks.load.mockResolvedValue([..."abcdefg"].map((hash) => kept(hash)));
		await open();
		expect(mocks.startScan).toHaveBeenCalledTimes(5);
		expect(stages().slice(5)).toEqual(["f line", "g line"]);
	});

	it("drops one whose receipt was dealt with on To review", async () => {
		mocks.load.mockResolvedValue([kept("a", { hash: "a", sentAt: 1 })]);
		await open();
		await poll();
		expect(stages()).toEqual([]);
		expect(mocks.forget).toHaveBeenCalledWith(["kept-a"]);
	});

	it("lists nothing twice, and leaves ready ones to To review", async () => {
		await open();
		queue.add(photos("a", "b"));
		await settle();
		server = {
			read: [{ hash: "a", ticket: ticket("t") }],
			running: ["b"],
			failed: [],
		};
		await poll();
		mocks.load.mockResolvedValue([
			{ ...kept("b"), key: keyOf("b"), hash: "b", sentAt: 1 },
		]);
		await open();
		expect(stages()).toEqual(["b reading"]);
	});

	it("counts what is left, without what is on its way", async () => {
		await open();
		queue.add(photos("a"));
		mocks.listUnsent.mockResolvedValue([keyOf("a"), "kept-b"]);
		expect(await queue.countLeft("user-1")).toBe(1);
	});

	it("shows one account nothing of another's", async () => {
		mocks.upload.mockReturnValue(new Promise(() => undefined));
		await open();
		queue.add(photos("a"));
		await queue.open("user-2", []);
		expect(stages()).toEqual([]);
		queue.close();
		expect(mocks.forgetAll).toHaveBeenCalled();
		queue.add(photos("a"));
		expect(stages()).toEqual([]);
	});
});
