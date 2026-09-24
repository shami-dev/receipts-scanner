import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * `Badge`, `Banner` and the plain `btn`/`progress` status roles each have one
 * home (`app/components/ui/`) that owns their tone → class mapping. A raw
 * `badge-info`/`badge-warning`/…, `btn-warning`/`btn-info`/`btn-success` or
 * `progress-*` status class anywhere else is the old, pre-`Banner`/`Badge`
 * styling surviving a redesign — see `docs/design-tokens.md` § Banner and the
 * danger→warning migration this guard follows on from. `btn-error`/
 * `btn-primary` are not status roles in this sense (a destructive or primary
 * action, not a Badge/Banner tone) and stay allowed anywhere.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));

const SCOPED_OUT = "components/ui/";

const STATUS_CLASS =
	/(?<![\w-])(?:[\w-]+:)*(?:badge-(?:info|success|warning|error|ghost)|btn-(?:warning|info|success)|progress-[a-z]+)(?![\w-])/g;

function findRawStatusClasses(src: string): string[] {
	return [...src.matchAll(STATUS_CLASS)].map((m) => m[0]);
}

describe("findRawStatusClasses", () => {
	it("flags a raw badge tone", () => {
		expect(
			findRawStatusClasses(`<span className="badge badge-ghost badge-xs">`),
		).toEqual(["badge-ghost"]);
	});

	it("flags a raw btn tone, but not btn-error or btn-primary", () => {
		expect(findRawStatusClasses(`"btn btn-warning btn-sm"`)).toEqual([
			"btn-warning",
		]);
		expect(findRawStatusClasses(`"btn btn-error btn-primary btn-sm"`)).toEqual(
			[],
		);
	});

	it("flags a raw progress tone, but not a bare progress", () => {
		expect(findRawStatusClasses(`"progress progress-warning mt-2"`)).toEqual([
			"progress-warning",
		]);
		expect(findRawStatusClasses(`"progress mt-2 w-56"`)).toEqual([]);
	});

	it("flags under a variant prefix", () => {
		expect(findRawStatusClasses(`"sm:badge-error"`)).toEqual([
			"sm:badge-error",
		]);
	});
});

describe("status classes outside app/components/ui/", () => {
	it("use Badge/Banner instead of a raw daisyUI status class", () => {
		const files = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
			.filter(
				(file) =>
					(file.endsWith(".tsx") || file.endsWith(".ts")) &&
					!file.endsWith(".test.ts") &&
					!file.endsWith(".test.tsx") &&
					!file.startsWith(SCOPED_OUT),
			)
			.sort();

		expect(files).toContain("routes/dashboard.tsx");

		const offenders: string[] = [];
		for (const file of files) {
			const src = readFileSync(join(APP_DIR, file), "utf8");
			src.split("\n").forEach((line, i) => {
				for (const token of findRawStatusClasses(line)) {
					offenders.push(`${file}:${i + 1} ${token}`);
				}
			});
		}

		expect(offenders).toEqual([]);
	});
});
