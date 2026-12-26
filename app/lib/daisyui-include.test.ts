import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * `app.css` names the daisyUI components the app uses, so that the rest aren't
 * downloaded. A class from a component that isn't named gets no CSS, silently:
 * lint, types and the build all pass. This finds those classes.
 *
 * Every string inside a `className` (or `iconClassName`, …) is checked. Strings elsewhere (a class
 * list kept in a constant) are checked for hyphenated classes only, since
 * "list" or "status" on its own is usually just a word.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));
const DAISYUI_DIRS = ["components", "utilities"].map((dir) =>
	fileURLToPath(new URL(`../../node_modules/daisyui/${dir}`, import.meta.url)),
);

function includedNames(): Set<string> {
	const css = readFileSync(join(APP_DIR, "app.css"), "utf8");
	const list = /@plugin "daisyui" \{[^}]*\binclude:([^;]*);/.exec(css)?.[1];
	return new Set(list?.split(",").map((name) => name.trim()));
}

/** The classes only a component left out of `app.css` would style. */
function classesLeftOut(): Map<string, string> {
	const included = includedNames();
	const styled = new Set<string>();
	const leftOut = new Map<string, string>();
	const files = DAISYUI_DIRS.flatMap((dir) =>
		readdirSync(dir).map((file) => join(dir, file)),
	);
	for (const file of files) {
		if (!file.endsWith(".css")) continue;
		const component = basename(file, ".css");
		const css = readFileSync(file, "utf8");
		// Not `.sm\:tab`: a breakpoint prefix is not a class of its own.
		for (const [, name] of css.matchAll(/\.([a-z][\w-]*)(?![\w-]|\\)/g)) {
			if (included.has(component)) styled.add(name);
			else leftOut.set(name, component);
		}
	}
	for (const name of styled) leftOut.delete(name);
	return leftOut;
}

/** Each class-like word in the file's strings, and whether a `className` holds it. */
function stringWords(file: string): { word: string; inClassName: boolean }[] {
	const source = ts.createSourceFile(
		file,
		readFileSync(file, "utf8"),
		ts.ScriptTarget.Latest,
		false,
		file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
	);
	const words: { word: string; inClassName: boolean }[] = [];
	function visit(node: ts.Node, inClassName: boolean) {
		if (ts.isImportDeclaration(node)) return;
		if (
			ts.isStringLiteralLike(node) ||
			ts.isTemplateHead(node) ||
			ts.isTemplateMiddleOrTemplateTail(node)
		) {
			for (const word of node.text.split(/\s+/)) {
				// `sm:hover:tab-active` → `tab-active`
				words.push({ word: word.replace(/^.*:/, ""), inClassName });
			}
		}
		const isClassName =
			ts.isJsxAttribute(node) && /className$/i.test(node.name.getText(source));
		ts.forEachChild(node, (child) => visit(child, inClassName || isClassName));
	}
	visit(source, false);
	return words;
}

describe("daisyUI components named in app.css", () => {
	it("cover every daisyUI class the app uses", () => {
		const leftOut = classesLeftOut();
		expect(leftOut.get("tabs-box")).toBe("tab");

		const missing: string[] = [];
		for (const name of readdirSync(APP_DIR, {
			recursive: true,
			encoding: "utf8",
		})) {
			if (!/\.tsx?$/.test(name) || /\.(test|server)\./.test(name)) continue;
			// The galleries import the one component only they use.
			const file = join(APP_DIR, name);
			const src = readFileSync(file, "utf8");
			for (const { word, inClassName } of stringWords(file)) {
				const component = leftOut.get(word);
				if (component === undefined) continue;
				if (!inClassName && !word.includes("-")) continue;
				if (src.includes(`"daisyui/components/${component}.css"`)) continue;
				missing.push(
					`${relative(APP_DIR, file)}: "${word}" needs ${component}`,
				);
			}
		}

		expect(missing).toEqual([]);
	});
});
