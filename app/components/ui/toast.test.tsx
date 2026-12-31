import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { Toast } from "./toast";

/**
 * Server-rendered markup only, as in `components/icons.test.tsx`: this repo has
 * no DOM environment, so the timer, its pause and the queue on screen were
 * checked in a browser instead. What is worth pinning without one is how a
 * screen reader hears each tone, what stays, and what the buttons are.
 */
const noop = () => undefined;
function markup(node: React.ReactElement): string {
	return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
}

describe("Toast", () => {
	it("announces good and neutral news politely, and closes by itself", () => {
		for (const tone of ["success", "neutral"] as const) {
			const html = markup(
				<Toast
					tone={tone}
					picture="saved"
					title="Receipt saved"
					onDismiss={noop}
				/>,
			);
			expect(html).toContain("<output");
			expect(html).toContain(`data-tone="${tone}"`);
			expect(html).toContain("toast-fuse");
			expect(html).not.toContain('aria-label="Close"');
		}
	});

	it("keeps a warning or an error until it is closed, and interrupts", () => {
		for (const tone of ["warning", "error"] as const) {
			const html = markup(
				<Toast
					tone={tone}
					picture="torn"
					title="Couldn't save the receipt"
					onDismiss={noop}
				/>,
			);
			expect(html).toContain('role="alert"');
			expect(html).toContain('aria-label="Close"');
			expect(html).not.toContain("toast-fuse");
		}
	});

	it("offers a page as a link and anything else as a button", () => {
		const link = markup(
			<Toast
				picture="scanned"
				title="3 receipts scanned"
				action={{ label: "Review", to: "/to-review" }}
				onDismiss={noop}
			/>,
		);
		expect(link).toMatch(/<a [^>]*href="\/to-review"[^>]*>Review<\/a>/);
		const button = markup(
			<Toast
				tone="error"
				picture="torn"
				title="Couldn't save"
				action={{ label: "Try again", onClick: noop }}
				onDismiss={noop}
			/>,
		);
		expect(button).toMatch(/<button[^>]*>Try again<\/button>/);
	});

	it("leaves the email notice out of the server's page, where it could cover the page's own message", () => {
		expect(
			markup(
				<Toast patient picture="emailed" title="1 receipt" onDismiss={noop} />,
			),
		).toBe("");
	});
});
