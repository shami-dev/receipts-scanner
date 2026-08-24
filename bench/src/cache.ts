/**
 * Content-addressed cache for prep outputs (`bench/.cache/<sha256>.<ext>`).
 *
 * HEIC decoding and PDF text-layer probing are pure functions of the source
 * bytes plus which prep produced the output — same input, same prep, same
 * output, forever. Keying on `sha256(source bytes + prep name + prep
 * version)` means a prep can be re-run for free after a code change (the
 * version bump invalidates its own entries) without invalidating anyone
 * else's. Pure speed win, no correctness risk — gitignored, since it holds
 * decoded real receipt content.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const CACHE_DIR = join(import.meta.dirname, "..", ".cache");

/** `sha256(source bytes + prep name + prep version)`, hex-encoded. */
export function cacheKey(
	sourceBytes: Uint8Array,
	prepName: string,
	prepVersion: string,
): string {
	return createHash("sha256")
		.update(sourceBytes)
		.update("\0")
		.update(prepName)
		.update("\0")
		.update(prepVersion)
		.digest("hex");
}

function entryPath(cacheDir: string, key: string, ext: string): string {
	return join(cacheDir, `${key}.${ext}`);
}

/** Reads a cached prep output, or `null` on a cache miss. */
export function cacheGet(
	key: string,
	ext: string,
	cacheDir: string = CACHE_DIR,
): Uint8Array | null {
	const path = entryPath(cacheDir, key, ext);
	if (!existsSync(path)) return null;
	return readFileSync(path);
}

/** Writes a prep output to the cache, creating `cacheDir` if needed. */
export function cacheSet(
	key: string,
	ext: string,
	bytes: Uint8Array,
	cacheDir: string = CACHE_DIR,
): void {
	if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
	writeFileSync(entryPath(cacheDir, key, ext), bytes);
}
