import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A `<button>` gets `cursor: pointer` for free from Tailwind's preflight, and
 * a real `<a href>` gets it natively from the browser, so most clickable
 * elements need nothing. But a DOM element standing in for one of those —
 * a `<li>` chart slot, a toggle row, a custom widget — doesn't, and this app
 * had exactly one: the by-month chart's slot (`column-chart.tsx`), fixed
 * alongside this guard. `className="btn ..."` is also exempt: daisyUI's
 * `.btn` sets `cursor: pointer` on whatever element it's applied to,
 * independent of tag (confirmed in the built CSS).
 *
 * Coverage is a literal `onClick=` on a lowercase (real DOM) opening tag.
 * A capitalized component (`<Panel onClick={...}>`) is out of scope — the
 * cursor is whichever element it forwards the handler to, which this can't
 * see — and so is a dotted one (`<fetcher.Form>`, a component, not a DOM
 * tag), and so is a handler attached by spreading a helper's return value
 * (`{...slotActivation(...)}`), the pattern `column-chart.tsx` used before
 * this guard. A class this scan can't see the text of — read from a named
 * constant (`className={ROW_CLASS}`) rather than spelled out on the tag —
 * is out of scope the same way. If any of these becomes the norm, widen the
 * scan rather than let the guard go quiet.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));

/**
 * Per file, the `onClick`-bearing tags allowed to skip `cursor-pointer` —
 * each a documented exception, not an oversight.
 */
const ALLOWED: Record<string, readonly string[]> = {};

function skipQuoted(src: string, start: number, quote: string): number {
	let i = start;
	while (i < src.length && src[i] !== quote) i += src[i] === "\\" ? 2 : 1;
	return i + 1;
}

function skipTemplate(src: string, start: number): number {
	let i = start;
	while (i < src.length) {
		const ch = src[i];
		if (ch === "\\") {
			i += 2;
			continue;
		}
		if (ch === "`") return i + 1;
		if (ch === "$" && src[i + 1] === "{") {
			i = skipBraceExpr(src, i + 2);
			continue;
		}
		i++;
	}
	return i;
}

/** Skips a `{…}` expression, starting just past the `{`; returns the index
 *  past its closing brace. */
function skipBraceExpr(src: string, start: number): number {
	let i = start;
	let depth = 1;
	while (i < src.length && depth > 0) {
		const ch = src[i];
		if (ch === '"' || ch === "'") {
			i = skipQuoted(src, i + 1, ch);
			continue;
		}
		if (ch === "`") {
			i = skipTemplate(src, i + 1);
			continue;
		}
		if (ch === "{") depth++;
		else if (ch === "}") depth--;
		i++;
	}
	return i;
}

/** Finds the end of a JSX opening tag starting at `start` (the index of its
 *  `<`); returns the index just past the tag's closing `>`. Quotes,
 *  templates and `{…}` expression props are skipped as opaque so a stray
 *  `>` inside one of those doesn't end the tag early. */
function findTagEnd(src: string, start: number): number {
	let i = start + 1;
	while (i < src.length) {
		const ch = src[i];
		if (ch === '"' || ch === "'") {
			i = skipQuoted(src, i + 1, ch);
		} else if (ch === "`") {
			i = skipTemplate(src, i + 1);
		} else if (ch === "{") {
			i = skipBraceExpr(src, i + 1);
		} else if (ch === ">") {
			return i + 1;
		} else {
			i++;
		}
	}
	return i;
}

// A leading `(?:[\w-]+:)*` absorbs responsive/state variants (`sm:`,
// `group-hover:`, …) the same way spacing-rhythm.test.ts's own checks do.
const CURSOR_CLASS = /(?:^|[\s"'`{])(?:[\w-]+:)*cursor-[a-z]+/;
const BTN_CLASS = /(?:^|[\s"'`{])(?:[\w-]+:)*btn(?:-[a-z]+)*(?:["'\s`}]|$)/;

/** Lines (`file:line <tag>`) of a lowercase, `onClick`-bearing opening tag
 *  in `src` that has neither its own `cursor-pointer` nor a reason it
 *  doesn't need one (`<button>`, a `btn`-classed element, a real `<a href>`,
 *  or an explicit `cursor-*` the author chose on purpose). */
function findUnpointedClickables(
	src: string,
	allowed: readonly string[] = [],
): string[] {
	const offenders: string[] = [];
	const opener = /<([a-z][\w.]*)/g;
	for (const match of src.matchAll(opener)) {
		const name = match[1] ?? "";
		const start = match.index;
		// A dotted name (`fetcher.Form`) is a component, not a DOM tag — the
		// same "out of scope" bucket as a capitalized one.
		if (name.includes(".")) continue;
		const end = findTagEnd(src, start);
		const text = src.slice(start, end);
		if (!/\bonClick=/.test(text)) continue;
		if (name === "button") continue;
		if (name === "a" && /\bhref=/.test(text)) continue;
		if (CURSOR_CLASS.test(text)) continue;
		if (BTN_CLASS.test(text)) continue;
		if (allowed.includes(name)) continue;
		const line = src.slice(0, start).split("\n").length;
		offenders.push(`${line} <${name}>`);
	}
	return offenders;
}

describe("findUnpointedClickables", () => {
	it("flags a clickable li with no cursor-pointer", () => {
		expect(
			findUnpointedClickables(`<li onClick={() => select(id)}>{name}</li>`),
		).toEqual(["1 <li>"]);
	});

	it("accepts a button — Tailwind preflight already makes it pointer", () => {
		expect(
			findUnpointedClickables(`<button onClick={dismiss}>Close</button>`),
		).toEqual([]);
	});

	it("accepts an element with its own cursor-pointer, in a plain or template className", () => {
		expect(
			findUnpointedClickables(
				`<div className="cursor-pointer" onClick={onSelect}>{label}</div>`,
			),
		).toEqual([]);
		expect(
			findUnpointedClickables(
				`<label className={\`flex cursor-pointer \${tint}\`} onClick={onToggle} />`,
			),
		).toEqual([]);
	});

	it("accepts a btn-classed element regardless of tag — daisyUI sets its own cursor", () => {
		expect(
			findUnpointedClickables(
				`<label className="btn btn-primary btn-sm" onClick={onPick}>Pick</label>`,
			),
		).toEqual([]);
	});

	it("accepts a real anchor with href, but flags one with only onClick", () => {
		expect(
			findUnpointedClickables(
				`<a href="/dashboard" onClick={track}>Dashboard</a>`,
			),
		).toEqual([]);
		expect(findUnpointedClickables(`<a onClick={track}>Dashboard</a>`)).toEqual(
			["1 <a>"],
		);
	});

	it("accepts an explicit non-pointer cursor as a deliberate choice", () => {
		expect(
			findUnpointedClickables(
				`<div className="cursor-not-allowed" onClick={noop} />`,
			),
		).toEqual([]);
	});

	it("accepts a variant-prefixed cursor-pointer or btn class", () => {
		expect(
			findUnpointedClickables(
				`<li className="sm:cursor-pointer" onClick={onSelect} />`,
			),
		).toEqual([]);
		expect(
			findUnpointedClickables(
				`<label className="group-hover:btn-primary" onClick={onPick} />`,
			),
		).toEqual([]);
	});

	it("ignores a capitalized component's onClick — the cursor is on whatever it forwards to", () => {
		expect(
			findUnpointedClickables(`<Panel onClick={onPick}>{children}</Panel>`),
		).toEqual([]);
	});

	it("ignores a dotted component's onClick — it's a component, not a DOM tag", () => {
		expect(
			findUnpointedClickables(
				`<fetcher.Form onClick={onPick}>{children}</fetcher.Form>`,
			),
		).toEqual([]);
	});

	it("ignores nested JSX props: a custom component's onClick doesn't leak from its own child's", () => {
		expect(
			findUnpointedClickables(
				`<Panel footer={<button onClick={add}>Add</button>} />`,
			),
		).toEqual([]);
	});

	it("respects a per-file allow-list", () => {
		expect(
			findUnpointedClickables(`<li onClick={onSelect}>{name}</li>`, ["li"]),
		).toEqual([]);
	});
});

describe("onClick-bearing DOM elements in app/", () => {
	it("all carry, or don't need, cursor-pointer", () => {
		const files = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
			.filter((file) => file.endsWith(".tsx"))
			.map((file) => join(APP_DIR, file))
			.sort();

		const offenders: string[] = [];
		for (const file of files) {
			const relPath = relative(APP_DIR, file);
			const src = readFileSync(file, "utf8");
			for (const offender of findUnpointedClickables(src, ALLOWED[relPath])) {
				offenders.push(`${relPath}:${offender}`);
			}
		}

		expect(offenders).toEqual([]);
	});
});
