import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dropzone } from "./dropzone";

describe("Dropzone", () => {
	it("takes files while there is room", () => {
		const html = renderToStaticMarkup(
			<Dropzone variant="compact" maxFiles={5} />,
		);
		expect(html).toContain("Have more receipts?");
		expect(html).not.toContain('disabled=""');
		expect(html).not.toContain("btn-disabled");
	});

	it("turns the picker and its button off once the list is full", () => {
		const html = renderToStaticMarkup(
			<Dropzone variant="compact" maxFiles={5} isFull />,
		);
		expect(html).toContain('disabled=""');
		expect(html).toContain("btn-disabled");
		expect(html).toContain("5 of 5 files added");
		expect(html).toContain("To add another, remove one first.");
	});
});
