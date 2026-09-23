import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Banner } from "./banner";

/**
 * Server-rendered markup only, as in `components/ui/toast.test.tsx` — this
 * repo has no DOM environment, so interaction (the dismiss button's click, a
 * focused jump target) is out of reach here and was checked in a browser
 * instead. What's worth pinning: the tone → class mapping, the one
 * radius/padding shape every banner shares, and the live-region/jump-target
 * accessibility story the review cues rely on.
 */
function markup(node: React.ReactElement): string {
	return renderToStaticMarkup(node);
}

describe("Banner", () => {
	it("tints every tone soft, mapping danger to daisyUI's own error role", () => {
		const success = markup(
			<Banner tone="success" icon={<span />} title="Matches" />,
		);
		const warning = markup(
			<Banner tone="warning" icon={<span />} title="Check this" />,
		);
		const danger = markup(
			<Banner tone="danger" icon={<span />} title="Can't be saved" />,
		);
		const neutral = markup(
			<Banner tone="neutral" icon={<span />} title="A constraint" />,
		);

		expect(success).toContain("border-success bg-success/10");
		expect(warning).toContain("border-warning bg-warning/10");
		expect(danger).toContain("border-error bg-error/10");
		expect(neutral).toContain("border-hairline bg-base-200/50");
	});

	it("has one radius and padding for every banner", () => {
		const html = markup(
			<Banner tone="warning" icon={<span />} title="Check this" />,
		);
		expect(html).toContain("rounded-box");
		expect(html).toContain("px-5 py-4");
	});

	it("announces itself from a live region and names a jump target by id", () => {
		const withId = markup(
			<Banner
				id="reconciliation-cue"
				tone="warning"
				icon={<span />}
				title="The items don't add up to the total paid"
			/>,
		);
		const withoutId = markup(
			<Banner tone="danger" icon={<span />} title="A duplicate notice" />,
		);

		// `<output>` is the implicit `role="status"` / `aria-live="polite"`.
		expect(withId).toContain("<output");
		expect(withId).toContain('id="reconciliation-cue"');
		expect(withId).toContain('tabindex="-1"');
		expect(withoutId).not.toContain("tabindex");
	});

	it("renders the detail line only when one is passed", () => {
		const withDetail = markup(
			<Banner
				tone="warning"
				icon={<span />}
				title="Check this"
				detail="Here's the extra line."
			/>,
		);
		const withoutDetail = markup(
			<Banner tone="warning" icon={<span />} title="Check this" />,
		);

		expect(withDetail).toContain("Here&#x27;s the extra line.");
		expect(withoutDetail).not.toContain("max-w-prose");
	});

	it("renders actions, wrapped below the detail line, only when passed", () => {
		const withActions = markup(
			<Banner
				tone="warning"
				icon={<span />}
				title="Check this"
				actions={<button type="button">Leave it</button>}
			/>,
		);
		const withoutActions = markup(
			<Banner tone="warning" icon={<span />} title="Check this" />,
		);

		expect(withActions).toContain("Leave it");
		expect(withActions).toContain("flex flex-wrap items-center gap-2");
		expect(withoutActions).not.toContain("flex flex-wrap items-center gap-2");
	});

	it("renders a dismiss button only when onDismiss is passed", () => {
		const dismissible = markup(
			<Banner
				tone="neutral"
				icon={<span />}
				title="Easier on a bigger screen"
				onDismiss={() => undefined}
			/>,
		);
		const notDismissible = markup(
			<Banner
				tone="neutral"
				icon={<span />}
				title="Easier on a bigger screen"
			/>,
		);

		expect(dismissible).toContain('aria-label="Dismiss"');
		expect(notDismissible).not.toContain('aria-label="Dismiss"');
	});
});
