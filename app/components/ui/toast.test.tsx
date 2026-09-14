import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Toast } from "./toast";

/**
 * Server-rendered markup only, as in `components/icons.test.tsx` — this repo
 * has no DOM environment, so the dismissal timer and the hover/focus hold are
 * out of reach here and were checked in a browser instead.
 *
 * What is worth pinning without one: the tone → daisyUI class mapping, which
 * is what decides whether a confirmation reads as affirmative or merely
 * factual and is a silent thing to get wrong, and the live region plus the
 * close button's accessible name, which are the whole of the toast's
 * accessibility story.
 */
function markup(node: React.ReactElement): string {
	return renderToStaticMarkup(node);
}

describe("Toast", () => {
	it("fills a success confirmation, and only quietly tints a neutral one", () => {
		const success = markup(
			<Toast tone="success" onDismiss={() => undefined}>
				Receipt saved.
			</Toast>,
		);
		const neutral = markup(
			<Toast tone="neutral" onDismiss={() => undefined}>
				Receipt discarded.
			</Toast>,
		);

		expect(success).toContain("alert alert-success");
		expect(success).not.toContain("alert-soft");
		expect(neutral).toContain("alert alert-soft");
		expect(neutral).not.toContain("alert-success");
	});

	it("is quiet by default — a toast says nothing about being a win", () => {
		expect(markup(<Toast onDismiss={() => undefined}>Done.</Toast>)).toContain(
			"alert-soft",
		);
	});

	it("maps warning and error to daisyUI's own alert tones", () => {
		const warning = markup(
			<Toast tone="warning" onDismiss={() => undefined}>
				We couldn&apos;t find that review.
			</Toast>,
		);
		const error = markup(
			<Toast tone="error" onDismiss={() => undefined}>
				Could not convert your photo.
			</Toast>,
		);

		expect(warning).toContain("alert alert-warning");
		expect(error).toContain("alert alert-error");
	});

	it("paints the close button in the alert's own ink, not the page's", () => {
		// Without `text-current`, daisyUI's `.btn-ghost` re-declares `color` as
		// `base-content`: on night's `success` fill that is a near-white glyph on
		// bright teal at 1.15:1. Inheriting the alert's `success-content` instead
		// measures 10.4:1 — so this class is the fix, not decoration.
		const html = markup(
			<Toast tone="success" onDismiss={() => undefined}>
				Receipt saved.
			</Toast>,
		);

		expect(html).toMatch(/<button[^>]*class="[^"]*\btext-current\b/);
	});

	it("announces the message from a live region and names its close button", () => {
		const html = markup(
			<Toast onDismiss={() => undefined}>
				Receipt discarded. The photo and the extracted items are gone.
			</Toast>,
		);

		// `<output>` is the implicit `role="status"` / `aria-live="polite"`.
		expect(html).toContain("<output");
		expect(html).toContain(
			"Receipt discarded. The photo and the extracted items are gone.",
		);
		expect(html).toContain('aria-label="Dismiss"');
	});

	it("pins itself to the corner above the nav", () => {
		// `toast`/`toast-end` are daisyUI's fixed bottom-right positioner and
		// `z-50` is what clears the `z-40` app nav; losing any of the three puts
		// the confirmation back in the page flow, which is what this replaced.
		expect(markup(<Toast onDismiss={() => undefined}>Done.</Toast>)).toContain(
			'class="toast toast-end z-50"',
		);
	});
});
