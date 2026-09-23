import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";

/**
 * Server-rendered markup only, as in `components/ui/toast.test.tsx` — this
 * repo has no DOM environment. What's worth pinning: the tone → daisyUI class
 * mapping (always soft, never a solid fill), and that "checking" is a plain
 * `neutral` badge with a spinner passed in, not a tone of its own.
 */
function markup(node: React.ReactElement): string {
	return renderToStaticMarkup(node);
}

describe("Badge", () => {
	it("tints every tone soft — a status is never a solid fill", () => {
		const info = markup(<Badge tone="info">Ready to scan</Badge>);
		const success = markup(<Badge tone="success">Saved</Badge>);
		const warning = markup(<Badge tone="warning">Needs review</Badge>);
		const danger = markup(<Badge tone="danger">Can&apos;t scan</Badge>);
		const neutral = markup(<Badge tone="neutral">Already saved</Badge>);

		expect(info).toContain("badge-soft badge-info");
		expect(success).toContain("badge-soft badge-success");
		expect(warning).toContain("badge-soft badge-warning");
		// `danger` maps to daisyUI's own `badge-error` — there is no `badge-danger`.
		expect(danger).toContain("badge-soft badge-error");
		expect(neutral).toContain("badge-neutral badge-soft");
	});

	it("has one size for every tone, and never breaks mid-pill", () => {
		const html = markup(<Badge tone="info">Ready to scan</Badge>);
		expect(html).toContain("badge-sm");
		expect(html).toContain("whitespace-nowrap");
	});

	it("renders an icon before the label when passed one", () => {
		const html = markup(
			<Badge tone="neutral" icon={<span data-testid="spinner" />}>
				Checking…
			</Badge>,
		);
		expect(html).toContain('data-testid="spinner"');
		expect(html.indexOf('data-testid="spinner"')).toBeLessThan(
			html.indexOf("Checking…"),
		);
	});

	it("renders nothing extra when no icon is passed", () => {
		const html = markup(<Badge tone="info">Ready to scan</Badge>);
		expect(html).not.toContain("loading-spinner");
		expect(html).not.toContain("undefined");
	});
});
