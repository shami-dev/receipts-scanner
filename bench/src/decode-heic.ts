/**
 * Decodes HEIC bytes to JPEG via macOS's built-in `sips` — already on the
 * machine, zero new dependencies. No adapter under evaluation accepts HEIC
 * directly, so every HEIC source in the corpus goes through this before any
 * prep or adapter sees it.
 *
 * Full resolution, no contrast boost: bench/README.md is explicit that
 * baking in enhancement hides the weakness the bench exists to measure.
 *
 * `sips` only operates on files, not stdin/stdout, so this round-trips
 * through a temp directory. The actual shell-out is injectable so callers
 * (and tests) can run this without `sips` installed — it is macOS-only and
 * the bench's CI job runs on Linux.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Bump when the decode command or its output format changes — invalidates only this prep's cache entries. */
export const HEIC_DECODE_VERSION = "v1";

/** Runs `sips` with the given arguments; throws on a non-zero exit. */
export type SipsRunner = (args: string[]) => void;

const runSipsForReal: SipsRunner = (args) => {
	execFileSync("sips", args, { stdio: "ignore" });
};

export function decodeHeicToJpeg(
	heicBytes: Uint8Array,
	runSips: SipsRunner = runSipsForReal,
): Uint8Array {
	const dir = mkdtempSync(join(tmpdir(), "bench-heic-decode-"));
	try {
		const inPath = join(dir, "input.heic");
		const outPath = join(dir, "output.jpg");
		writeFileSync(inPath, heicBytes);
		runSips(["-s", "format", "jpeg", inPath, "--out", outPath]);
		return readFileSync(outPath);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
