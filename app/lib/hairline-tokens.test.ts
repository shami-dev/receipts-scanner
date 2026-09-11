import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * `--color-hairline` / `-soft` / `--color-track` / `--color-wash` (app.css)
 * replace `border-base-300`, `border-base-200`, `divide-base-200` and
 * `bg-base-300` app-wide (see docs/design-tokens.md § "Hairlines and fills").
 * Reintroducing one of those utilities silently brings back the low-contrast
 * borders this guards against — lint, types and the build all pass either way.
 *
 * `bg-base-200` itself is not flagged: a handful of translucent
 * `bg-base-200/40`-`/60` panel grounds are a deliberate, documented exception
 * left for a follow-up.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));

const OFFENDING_PATTERN =
	/\b(?:border|divide|outline|ring)-base-(?:200|300)\b|\bbg-base-300\b/;

describe("hairline tokens in app/", () => {
	it("never reintroduces border/divide/outline/ring-base-200/300 or bg-base-300", () => {
		const files = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
			.filter(
				(file) =>
					(file.endsWith(".tsx") ||
						file.endsWith(".ts") ||
						file.endsWith(".css")) &&
					!file.endsWith(".test.ts") &&
					!file.endsWith(".test.tsx"),
			)
			.map((file) => join(APP_DIR, file));

		const offenders: string[] = [];
		for (const file of files) {
			const src = readFileSync(file, "utf8");
			src.split("\n").forEach((line, i) => {
				if (OFFENDING_PATTERN.test(line)) {
					offenders.push(`${relative(APP_DIR, file)}:${i + 1}`);
				}
			});
		}

		expect(offenders).toEqual([]);
	});
});
