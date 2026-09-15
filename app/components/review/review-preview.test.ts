import { describe, expect, it } from "vitest";
import { anchoredScrollOffset, clamp, fractionAlong } from "./review-preview";

/**
 * Pure-function coverage for the zoom-anchor math — the fix for a `+`/click
 * zoom jumping the photo to an unrelated crop. This repo has no DOM test
 * environment, so the `useLayoutEffect` that actually applies these numbers
 * to `scrollLeft`/`scrollTop` was verified live in a browser instead (against
 * `/dev/flow-b`); what's pinned here is the arithmetic underneath it, which is
 * easy to silently break with a sign or operand swap in a future edit.
 */

describe("clamp", () => {
	it("passes a value through unchanged when it's already in range", () => {
		expect(clamp(5, 0, 10)).toBe(5);
	});

	it("pulls a value up to the minimum", () => {
		expect(clamp(-5, 0, 10)).toBe(0);
	});

	it("pulls a value down to the maximum", () => {
		expect(clamp(15, 0, 10)).toBe(10);
	});
});

describe("fractionAlong", () => {
	it("returns 0 at the start of the rect and 1 at the end", () => {
		expect(fractionAlong(100, 100, 200)).toBe(0);
		expect(fractionAlong(300, 100, 200)).toBe(1);
	});

	it("returns 0.5 at the rect's center", () => {
		expect(fractionAlong(200, 100, 200)).toBe(0.5);
	});

	it("clamps a point outside the rect to 0 or 1, rather than an out-of-range fraction", () => {
		expect(fractionAlong(0, 100, 200)).toBe(0);
		expect(fractionAlong(1000, 100, 200)).toBe(1);
	});

	it("falls back to the center for a zero-size rect", () => {
		expect(fractionAlong(50, 50, 0)).toBe(0.5);
	});
});

describe("anchoredScrollOffset", () => {
	it("centers the content when the anchor is content-center and the viewport point is container-center", () => {
		// A 1000px-wide image, anchor at its exact middle (0.5), asked to land
		// back at the container's own center (50px into a 100px-wide container).
		// The container should scroll so the image's middle (500px in) sits
		// 50px from the container's left edge: scrollLeft = 500 - 50 = 450.
		expect(anchoredScrollOffset(0.5, 1000, 50, 0)).toBe(450);
	});

	it("keeps a point at the container's own edge glued to that edge", () => {
		// Anchor fraction 0, viewport point exactly at the container's left
		// edge (0) — the content's own start should land at scrollLeft 0.
		expect(anchoredScrollOffset(0, 1000, 0, 0)).toBe(0);
	});

	it("accounts for the container's own offset from the viewport origin", () => {
		// Same as the center case above, but the container itself starts at
		// viewport x=20 rather than x=0 — the viewport point must be measured
		// relative to the container, not the raw viewport.
		expect(anchoredScrollOffset(0.5, 1000, 70, 20)).toBe(450);
	});

	it("reproduces the exact click-to-zoom case verified live in the browser", () => {
		// From a live /dev/flow-b measurement: a 658×291 fitted image (height
		// constrained by the panel, per the `fitted` className), clicked at
		// viewport (402, 553), against a container starting at (57, 495.09).
		// Once zoomed to 300%, the image switches to width-driven sizing at its
		// own aspect ratio (no longer height-capped), rendering at 1974×3509 —
		// this is the same computation `zoomTo` performs for a click, and these
		// are the real `getBoundingClientRect()`/`offsetWidth`/`offsetHeight`
		// values captured from that session, not derived ones.
		const imgRect = {
			left: 58,
			top: 494.0859375,
			width: 658,
			height: 291.1484375,
		};
		const containerRect = { left: 57, top: 495.0859375 };
		const click = { x: 402, y: 553 };
		const zoomedImgWidth = 1974;
		const zoomedImgHeight = 3509;

		const fracX = fractionAlong(click.x, imgRect.left, imgRect.width);
		const fracY = fractionAlong(click.y, imgRect.top, imgRect.height);

		expect(
			anchoredScrollOffset(fracX, zoomedImgWidth, click.x, containerRect.left),
		).toBeCloseTo(687, 0);
		expect(
			anchoredScrollOffset(fracY, zoomedImgHeight, click.y, containerRect.top),
		).toBeCloseTo(652, 0);
	});
});
