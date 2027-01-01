import { afterEach, describe, expect, it, vi } from "vitest";
import {
	forgetOldUploadFiles,
	loadUploadFiles,
	SAVED_FILE_TTL_MS,
	saveUploadFiles,
	sortSavedFiles,
} from "~/lib/saved-upload-files";

const NOW = 1_800_000_000_000;

describe("sortSavedFiles", () => {
	it("restores this user's files in the order they were picked", () => {
		const records = [
			{ key: "second", userId: "u1", savedAt: NOW - 1 },
			{ key: "first", userId: "u1", savedAt: NOW - 2 },
		];
		const { current, expired } = sortSavedFiles(records, "u1", NOW);
		expect(current.map((r) => r.key)).toEqual(["first", "second"]);
		expect(expired).toEqual([]);
	});

	it("never restores another account's files, and deletes them", () => {
		const records = [{ key: "theirs", userId: "u2", savedAt: NOW }];
		expect(sortSavedFiles(records, "u1", NOW)).toEqual({
			current: [],
			expired: ["theirs"],
		});
	});

	it("deletes files past their keep time", () => {
		const records = [
			{ key: "old", userId: "u1", savedAt: NOW - SAVED_FILE_TTL_MS },
			{ key: "fresh", userId: "u1", savedAt: NOW - SAVED_FILE_TTL_MS + 1 },
		];
		const { current, expired } = sortSavedFiles(records, "u1", NOW);
		expect(current.map((r) => r.key)).toEqual(["fresh"]);
		expect(expired).toEqual(["old"]);
	});
});

describe("without IndexedDB", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("saves nothing and restores nothing, without throwing", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		vi.stubGlobal("indexedDB", undefined);
		const file = new File(["x"], "receipt.jpg", { type: "image/jpeg" });
		await expect(
			saveUploadFiles("u1", [{ key: "a", file }]),
		).resolves.toBeUndefined();
		await expect(loadUploadFiles("u1")).resolves.toEqual([]);
		await expect(forgetOldUploadFiles()).resolves.toBeUndefined();
	});
});
