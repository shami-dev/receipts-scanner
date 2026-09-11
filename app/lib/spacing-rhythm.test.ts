import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The dashboard, the app nav, and the upload / review flows sit on a 4px grid
 * and the documented type scale (docs/design-tokens.md § "Spacing" and §
 * "Dashboard panels"). Both are easy to break without noticing — an off-grid
 * step or the 12px rung passes lint, types and the build, and reads as
 * roughly right in review — so this fails on the two kinds of utility that
 * break them:
 *
 * - `text-2xs`, the 12px non-reading rung, anywhere in scope except the two
 *   sanctioned sites listed in `ALLOWED`;
 * - a fractional spacing or size step (`2.5`, `1.5`, `0.25`, …, with any
 *   variant or a leading `-`), which lands off the 4px grid. `0.5` (2px) is
 *   allowed only as an optical nudge, and only where `ALLOWED` lists it.
 *
 * Arbitrary values (`h-[10px]`, `grid-cols-[…]`) are not scanned; write those
 * in multiples of 0.25rem.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));

/** Paths under `app/`; a trailing `/` covers the directory recursively. */
const SCOPE = [
	"routes/dashboard.tsx",
	"routes/app/layout.tsx",
	"routes/upload.tsx",
	"routes/upload.review.tsx",
	"components/theme-menu.tsx",
	"components/user-menu.tsx",
	"components/dashboard/",
	"components/upload/",
	"components/review/",
	"components/ui/",
];

/**
 * The `0.5` utilities and the `text-2xs` uses allowed, per file — each a
 * documented exception, not layout.
 */
const NUDGES: Record<string, readonly string[]> = {
	// The 2px between a nav link and its underline.
	"routes/app/layout.tsx": ["pb-0.5"],
	// Vertical padding inside the `Per trip` pill.
	"components/dashboard/store-table.tsx": ["py-0.5"],
	// The checkbox's top edge against the first line of its multi-line label.
	"components/review/discard-dialog.tsx": ["mt-0.5"],
	// The flag icon's top edge against the first line of its paragraph, in
	// both the per-line cue and the once-per-receipt rollup.
	"components/review/non-food-cue.tsx": ["mt-0.5"],
	// The "Proposed" badge's top edge against the first line of its paragraph,
	// plus the `aria-hidden` row ordinal — a non-reading mark, not body text.
	"components/review/review-item-row.tsx": ["mt-0.5", "text-2xs"],
	// The file-extension chip — a non-reading mark, not body text.
	"components/upload/file-thumb.tsx": ["text-2xs"],
};

const SPACING_PREFIX =
	"[pm][xytblrse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|right|bottom|left|start|end|size|(?:min-|max-)?[hw]";

const FRACTIONAL_STEP = new RegExp(
	`(?<![\\w-])(?:[\\w-]+:)*-?(?:${SPACING_PREFIX})-\\d+\\.\\d+(?![\\w.])`,
	"g",
);

const TEXT_2XS = /(?<![\w-])(?:[\w-]+:)*text-2xs(?![\w-])/g;

/** Off-scale utilities in `src`, less the nudges `allowed` names. */
function findOffScale(src: string, allowed: readonly string[] = []): string[] {
	const found: string[] = [];
	for (const [token] of src.matchAll(FRACTIONAL_STEP)) {
		const utility = token.slice(token.lastIndexOf(":") + 1);
		if (!allowed.includes(utility)) found.push(token);
	}
	for (const [token] of src.matchAll(TEXT_2XS)) {
		const utility = token.slice(token.lastIndexOf(":") + 1);
		if (!allowed.includes(utility)) found.push(token);
	}
	return found;
}

describe("findOffScale", () => {
	it("flags half steps, with variants, axes and a leading minus", () => {
		expect(
			findOffScale(
				`"py-2.5 sm:gap-x-1.5 -mt-3.5 lg:size-2.5 min-h-1.5 space-y-1.5 left-1.5"`,
			),
		).toEqual([
			"py-2.5",
			"sm:gap-x-1.5",
			"-mt-3.5",
			"lg:size-2.5",
			"min-h-1.5",
			"space-y-1.5",
			"left-1.5",
		]);
	});

	it("flags quarter steps, and 0.5 unless the file allows it", () => {
		expect(findOffScale(`"px-1.25 gap-0.5 pb-0.5"`, ["pb-0.5"])).toEqual([
			"px-1.25",
			"gap-0.5",
		]);
	});

	it("flags text-2xs under a variant, and unless the file allows it", () => {
		expect(findOffScale(`"text-xs sm:text-2xs"`)).toEqual(["sm:text-2xs"]);
		expect(findOffScale(`"text-xs text-2xs"`, ["text-2xs"])).toEqual([]);
	});

	it("accepts grid steps, fractions that are not spacing, and arbitrary values", () => {
		expect(
			findOffScale(
				`"px-5 py-2 h-44 w-14 gap-3 -translate-y-1/2 w-[52%] grid-cols-[1.75rem_minmax(0,1fr)] opacity-60 text-2xl" calc(100% + 0.25rem)`,
			),
		).toEqual([]);
	});
});

describe("dashboard, nav, upload and review classes", () => {
	it("stay on the 4px grid and off text-2xs", () => {
		const files = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
			.filter(
				(file) =>
					(file.endsWith(".tsx") || file.endsWith(".ts")) &&
					!file.endsWith(".test.ts") &&
					!file.endsWith(".test.tsx") &&
					SCOPE.some((path) =>
						path.endsWith("/") ? file.startsWith(path) : file === path,
					),
			)
			.sort();

		// The scope must actually match files, or the guard passes vacuously.
		expect(files).toContain("routes/dashboard.tsx");
		expect(files).toContain("components/dashboard/panel-card.tsx");
		expect(files).toContain("routes/upload.tsx");
		expect(files).toContain("components/review/review-item-row.tsx");

		const offenders: string[] = [];
		for (const file of files) {
			const src = readFileSync(join(APP_DIR, file), "utf8");
			src.split("\n").forEach((line, i) => {
				for (const token of findOffScale(line, NUDGES[file])) {
					offenders.push(`${file}:${i + 1} ${token}`);
				}
			});
		}

		expect(offenders).toEqual([]);
	});
});
