import type { Icon as PhosphorIcon } from "@phosphor-icons/react/dist/lib/types";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as icons from "./icons";

/**
 * Every export here goes through `boldOnly`, and the production build keeps
 * only the bold weight of each glyph. Verify the first by comparing each icon
 * with Phosphor's own glyph drawn bold (equal) and regular (different) —
 * catches one that was re-exported straight from Phosphor and skipped the
 * wrapper, which would draw nothing in production.
 */
describe("app icon set", () => {
	it.each(Object.entries(icons))("%s is drawn bold", async (name, Glyph) => {
		const glyphName = name.replace(/Icon$/, "");
		const phosphor: Record<string, PhosphorIcon> = await import(
			`../../node_modules/@phosphor-icons/react/dist/ssr/${glyphName}.es.js`
		);
		const Original = phosphor[glyphName];
		const markup = renderToStaticMarkup(<Glyph aria-hidden />);

		expect(markup).toBe(
			renderToStaticMarkup(<Original aria-hidden weight="bold" />),
		);
		expect(markup).not.toBe(
			renderToStaticMarkup(<Original aria-hidden weight="regular" />),
		);
	});
});
