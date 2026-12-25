import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FileRow } from "./file-row";

describe("FileRow", () => {
	it("opens its link from the whole row only when asked to", () => {
		const row = <FileRow thumb={null} title="receipt.jpg" />;
		expect(renderToStaticMarkup(row)).not.toContain("row-link-host");
		expect(
			renderToStaticMarkup(
				<FileRow thumb={null} title="receipt.jpg" rowLink />,
			),
		).toContain("row-link-host");
	});

	it("can hold a disclosure in its detail", () => {
		// Inside a `<p>` the browser would move it out, and hydration would fail.
		const html = renderToStaticMarkup(
			<FileRow
				thumb={null}
				title="shop@example.test"
				detail={
					<details>
						<summary>Show message</summary>
						<p>Thanks for your order.</p>
					</details>
				}
			/>,
		);
		expect(html).toContain("<details>");
		expect(html.split("<details>")[0]).not.toContain("<p");
	});
});
