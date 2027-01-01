import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Combobox } from "./combobox";

/**
 * Server-rendered markup only, as in `toast.test.tsx` — this repo has no DOM
 * environment, so the open/filter/keyboard/click-outside behavior Base UI's
 * `Autocomplete` provides can't be exercised here (it needs a real DOM for
 * Floating UI positioning and portal effects). Those were checked in a
 * browser instead.
 *
 * What is worth pinning without one: that the value/id/placeholder reach the
 * actual `<input>`.
 */
function markup(node: React.ReactElement): string {
	return renderToStaticMarkup(node);
}

describe("Combobox", () => {
	it("passes id, value and placeholder through to the input", () => {
		const html = markup(
			<Combobox
				id="item-0-subcategory"
				value="Fresh Fruit"
				options={["Fresh Fruit", "Fresh Vegetables"]}
				onChange={() => undefined}
				placeholder="Type or pick a subcategory"
			/>,
		);

		expect(html).toContain('id="item-0-subcategory"');
		expect(html).toContain('value="Fresh Fruit"');
		expect(html).toContain('placeholder="Type or pick a subcategory"');
	});

	it("renders with an empty options list and an emptyMessage without crashing", () => {
		expect(() =>
			markup(
				<Combobox
					id="item-0-productType"
					value=""
					options={[]}
					onChange={() => undefined}
					emptyMessage="No product types saved for this subcategory yet"
				/>,
			),
		).not.toThrow();
	});
});
