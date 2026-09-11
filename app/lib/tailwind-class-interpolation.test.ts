import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Tailwind's class scanner reads `px-4${` as one token, so a class written
 * against a template interpolation gets no CSS rule — silently: lint, types
 * and the build all pass, and the class only works if it happens to appear
 * un-glued somewhere else in the source. This bit the dashboard twice
 * (`transition-opacity`, `font-normal`, `sm:text-base`).
 *
 * So inside a `className={`…`}` template, every `${` must follow whitespace or
 * the opening backtick, and an interpolated value carries no leading space of
 * its own: `` `px-4 ${tint}` `` with `tint = dimmed ? "bg-base-200/50" : ""`.
 * That also rules out `}${`, which would glue two values at runtime once
 * neither carries a space.
 *
 * Coverage is the in-place literal only — `className={`…`}`. A template
 * passed through a helper (`className={cn(`…`)}`), chosen by a ternary of two
 * templates, or built into a variable first is not scanned. None of those
 * exist in app/ today; if one is introduced, widen `opener` rather than let the
 * guard go quiet.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));

/** Indices of every glued `${` in `src`'s `className` template literals. */
function findGluedInterpolations(src: string): number[] {
	const glued: number[] = [];
	const opener = /className=\{`/g;
	for (const match of src.matchAll(opener)) {
		scanTemplate(src, match.index + match[0].length, glued);
	}
	return glued;
}

/** Walks a template body starting just past its backtick; returns the index
 *  past its closing backtick. Nested templates inside `${}` are class strings
 *  too, so they are held to the same rule. */
function scanTemplate(src: string, bodyStart: number, glued: number[]): number {
	let i = bodyStart;
	while (i < src.length) {
		const ch = src[i];
		if (ch === "\\") {
			i += 2;
		} else if (ch === "`") {
			return i + 1;
		} else if (ch === "$" && src[i + 1] === "{") {
			if (i !== bodyStart && !/\s/.test(src[i - 1] ?? "")) glued.push(i);
			i = skipExpression(src, i + 2, glued);
		} else {
			i++;
		}
	}
	return i;
}

/** Skips a `${…}` expression, starting just past `${`; returns the index past
 *  its closing brace. */
function skipExpression(
	src: string,
	exprStart: number,
	glued: number[],
): number {
	let i = exprStart;
	let depth = 1;
	while (i < src.length && depth > 0) {
		const ch = src[i];
		if (ch === "`") {
			i = scanTemplate(src, i + 1, glued);
			continue;
		}
		if (ch === '"' || ch === "'") {
			i++;
			while (i < src.length && src[i] !== ch) i += src[i] === "\\" ? 2 : 1;
			i++;
			continue;
		}
		if (ch === "{") depth++;
		else if (ch === "}") depth--;
		i++;
	}
	return i;
}

// Fixtures are template literals with `\${` escapes, not plain strings: they
// are source text that contains `${` on purpose.
describe("findGluedInterpolations", () => {
	it("flags a class glued to an interpolation", () => {
		expect(
			findGluedInterpolations(`<a className={\`px-4\${tint}\`} />`),
		).toHaveLength(1);
	});

	it("flags two interpolations glued to each other", () => {
		expect(
			findGluedInterpolations(
				`<a className={\`px-4 \${a ? "x" : "y"}\${tint}\`} />`,
			),
		).toHaveLength(1);
	});

	it("accepts a spaced interpolation, a leading one, and a nested template", () => {
		expect(
			findGluedInterpolations(
				`<a className={\`\${SIZE[size]} px-4 \${open ? \`a \${b}\` : "}"}\`} />`,
			),
		).toEqual([]);
	});

	it("ignores template literals that are not class lists", () => {
		expect(findGluedInterpolations(`const id = \`item-\${index}\`;`)).toEqual(
			[],
		);
	});
});

describe("className templates in app/", () => {
	it("never glue a class to an interpolation", () => {
		const files = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
			.filter((file) => file.endsWith(".tsx"))
			.map((file) => join(APP_DIR, file));

		const offenders: string[] = [];
		for (const file of files) {
			const src = readFileSync(file, "utf8");
			for (const index of findGluedInterpolations(src)) {
				const line = src.slice(0, index).split("\n").length;
				offenders.push(`${relative(APP_DIR, file)}:${line}`);
			}
		}

		expect(offenders).toEqual([]);
	});
});
