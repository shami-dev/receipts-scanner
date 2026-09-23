import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Combobox } from "./combobox";

/**
 * Server-rendered markup only, as in `toast.test.tsx` — this repo has no DOM
 * environment, so the open/filter/keyboard/click-outside behavior Base UI's
 * `Autocomplete` provides can't be exercised here (it needs a real DOM for
 * Floating UI positioning and portal effects). Those were checked in a
 * browser instead, against `/dev/flow-b`.
 *
 * What is worth pinning without one: that the value/id/placeholder reach the
 * actual `<input>`, and the `input-warning` / `input-info` / `input-bordered`
 * class swap — a silent thing to get wrong, since it's the only visual
 * difference between a plain suggestion and a flagged field.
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

	it("borders plainly by default, and takes on the caller's tone", () => {
		const plain = markup(
			<Combobox
				id="item-0-productType"
				value="Whole Milk"
				options={["Milk", "Whole Milk"]}
				onChange={() => undefined}
			/>,
		);
		const warned = markup(
			<Combobox
				id="item-0-subcategory"
				value="Salads"
				options={["Fresh Fruit"]}
				onChange={() => undefined}
				tone="warning"
			/>,
		);
		const info = markup(
			<Combobox
				id="item-0-subcategory"
				value="Salads"
				options={["Fresh Fruit"]}
				onChange={() => undefined}
				tone="info"
			/>,
		);

		expect(plain).toMatch(/<input[^>]*class="[^"]*\binput-bordered\b/);
		expect(plain).not.toMatch(
			/<input[^>]*class="[^"]*\binput-(warning|info)\b/,
		);
		expect(warned).toMatch(/<input[^>]*class="[^"]*\binput-warning\b/);
		expect(warned).not.toMatch(/<input[^>]*class="[^"]*\binput-bordered\b/);
		expect(info).toMatch(/<input[^>]*class="[^"]*\binput-info\b/);
		expect(info).not.toMatch(/<input[^>]*class="[^"]*\binput-bordered\b/);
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
