import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Every page is drawn in the colour roles of `styles/roles.css`. The names from
 * before would bring the old look back, or no colour at all: daisyUI's grounds
 * (`bg-base-200`), its status colours (`btn-warning`, `text-error`), and the
 * hairline tokens, which are gone. Lint, types and the build pass either way.
 *
 * `text-base-content` stays: it is the ink of the text around the headings.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));

const OLD_STYLE =
	/(?<![\w-])(?:bg|border(?:-[trblxy])?|divide|outline|ring|fill|stroke|text|btn|from|to)-(?:base-[123]00|info|success|warning|error|neutral|secondary|accent|hairline|hairline-soft|track|wash)(?![\w-])/g;

const findOldStyles = (src: string): string[] =>
	[...src.matchAll(OLD_STYLE)].map(([name]) => name);

describe("findOldStyles", () => {
	it("flags the old grounds, lines and status colours, with any variant", () => {
		expect(
			findOldStyles(
				`"border-hairline border-b wide:bg-base-200/60 btn-error hover:text-warning"`,
			),
		).toEqual(["border-hairline", "bg-base-200", "btn-error", "text-warning"]);
	});

	it("leaves the roles and the text's own ink alone", () => {
		expect(
			findOldStyles(
				`"bg-card border-rule text-base-content/70 text-danger-ink btn-primary"`,
			),
		).toEqual([]);
	});
});

describe("app/", () => {
	it("has none of the old styles left", () => {
		const offenders = readdirSync(APP_DIR, {
			recursive: true,
			encoding: "utf8",
		})
			.filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
			.flatMap((file) =>
				findOldStyles(readFileSync(join(APP_DIR, file), "utf8")).map(
					(name) => `${relative(APP_DIR, join(APP_DIR, file))}: ${name}`,
				),
			);
		expect(offenders).toEqual([]);
	});
});
