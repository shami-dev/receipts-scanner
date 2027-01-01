import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Against a real (temporary, local) libSQL database, as what is tested is the
 * SQL: several scans of one user start and end at once, in one row.
 */

const directory = mkdtempSync(join(tmpdir(), "scan-log-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Set before anything imports db/config.ts, which resolves the target once at
// module scope.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

let log: typeof import("~/lib/scan-log.server");
let db: typeof import("../../db")["db"];
let schema: typeof import("../../db")["schema"];

const USER = "user-1";
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const a = { hash: "a", filename: "a.jpg" };
const b = { hash: "b", filename: "b.jpg" };
const failure = {
	filename: "a.jpg",
	message: "Couldn't read it.",
	reason: "transient",
	fix: "retry",
} as const;

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	log = await import("~/lib/scan-log.server");
	({ db, schema } = await import("../../db"));
	await db.insert(schema.user).values([
		{ id: USER, email: "one@example.com" },
		{ id: "user-2", email: "two@example.com" },
	]);
});
beforeEach(async () => {
	await db.delete(schema.lastUploadBatch);
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe("the scan log", () => {
	it("holds what is being read until it is over", async () => {
		expect(await log.readScanLog(USER, NOW)).toEqual({
			running: [],
			failed: [],
		});
		expect(await log.noteScanStarted(USER, a, NOW)).toBe(true);
		expect(await log.noteScanStarted(USER, b, NOW)).toBe(true);
		expect((await log.readScanLog(USER, NOW)).running).toEqual(["a", "b"]);
		await log.noteScanEnded(USER, "a", undefined, NOW);
		expect(await log.readScanLog(USER, NOW)).toEqual({
			running: ["b"],
			failed: [],
		});
	});

	it("lets the same file be read once at a time", async () => {
		const answers = await Promise.all([
			log.noteScanStarted(USER, a, NOW),
			log.noteScanStarted(USER, a, NOW),
			log.noteScanStarted("user-2", a, NOW),
		]);
		expect(answers.filter(Boolean)).toHaveLength(2);
		await log.noteScanEnded(USER, "a", undefined, NOW);
		expect(await log.noteScanStarted(USER, a, NOW)).toBe(true);
	});

	it("keeps each scan's own ending when several end at once", async () => {
		const hashes = ["a", "b", "c", "d", "e"];
		await Promise.all(
			hashes.map((hash) =>
				log.noteScanStarted(USER, { hash, filename: hash }, NOW),
			),
		);
		await Promise.all(
			hashes.map((hash) =>
				log.noteScanEnded(USER, hash, hash < "d" ? failure : undefined, NOW),
			),
		);
		const { running, failed } = await log.readScanLog(USER, NOW);
		expect(running).toEqual([]);
		expect(failed.map(({ hash }) => hash).sort()).toEqual(["a", "b", "c"]);
	});

	it("forgets a failure once the file is read again or removed", async () => {
		await log.noteScanStarted(USER, a, NOW);
		await log.noteScanEnded(USER, "a", failure, NOW);
		await log.noteScanStarted(USER, a, NOW);
		expect((await log.readScanLog(USER, NOW)).failed).toEqual([]);

		await log.noteScanEnded(USER, "a", failure, NOW);
		await log.forgetFailedScan("user-2", "a", NOW);
		expect((await log.readScanLog(USER, NOW)).failed).toHaveLength(1);
		await log.forgetFailedScan(USER, "a", NOW);
		expect((await log.readScanLog(USER, NOW)).failed).toEqual([]);
	});

	it("counts a scan that never ended as failed, and lets it start again", async () => {
		await log.noteScanStarted(USER, a, NOW);
		const later = NOW + log.SCAN_CEILING_MS;
		// Another one starts, and must not take the first with it.
		await log.noteScanStarted(USER, b, later);
		expect(await log.readScanLog(USER, later)).toEqual({
			running: ["b"],
			failed: [
				{
					...a,
					at: NOW,
					reason: "transient",
					fix: "retry",
					message: expect.stringContaining("Try again"),
				},
			],
		});
		expect(await log.noteScanStarted(USER, a, later)).toBe(true);
		expect(await log.readScanLog(USER, later)).toEqual({
			running: ["b", "a"],
			failed: [],
		});
		await log.forgetFailedScan(USER, "a", later);
		expect((await log.readScanLog(USER, later)).running).toEqual(["b", "a"]);
		const last = later + log.SCAN_CEILING_MS;
		await log.forgetFailedScan(USER, "a", last);
		expect(
			(await log.readScanLog(USER, last)).failed.map(({ hash }) => hash),
		).toEqual(["b"]);
	});

	it("drops failures after a week, and what older versions left", async () => {
		await db.insert(schema.lastUploadBatch).values({
			userId: USER,
			createdAt: new Date(NOW),
			version: "1",
			ok: [{ filename: "old.jpg", token: "t", needsReviewCount: 0 }],
			failed: [{ filename: "old.jpg", message: "No.", fix: "replace" }],
		});
		expect(await log.readScanLog(USER, NOW)).toEqual({
			running: [],
			failed: [],
		});
		await log.noteScanStarted(USER, a, NOW);
		await log.noteScanEnded(USER, "a", failure, NOW);
		expect((await log.readScanLog(USER, NOW)).failed).toHaveLength(1);
		expect((await log.readScanLog(USER, NOW + 7 * DAY)).failed).toEqual([]);
	});
});
