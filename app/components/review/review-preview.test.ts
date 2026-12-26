import { describe, expect, it } from "vitest";
import {
	anchoredScrollOffset,
	clamp,
	fillWidthZoom,
	fractionAlong,
	heldZoom,
	renderedSize,
	snapsTo,
	touchesOn,
} from "./review-preview";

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

/** A 1206×9127 Lidl roll — the real, extreme aspect ratio (~1:7.6) the
 * fit-width default exists for — in a 622×459 panel (a tablet-width review
 * page, measured live). */
const tallReceipt = {
	naturalWidth: 1206,
	naturalHeight: 9127,
	panelWidth: 622,
	panelHeight: 459,
};

describe("fillWidthZoom", () => {
	it("is 100 for a photo that already fills the width when whole", () => {
		expect(
			fillWidthZoom({
				naturalWidth: 1600,
				naturalHeight: 900,
				panelWidth: 622,
				panelHeight: 459,
			}),
		).toBe(100);
	});

	it("is the whole-photo width's shortfall for a tall receipt", () => {
		// Whole, the roll is 459 × 1206/9127 ≈ 60.65px wide, so filling 622px
		// takes ≈ 10.26× that.
		expect(fillWidthZoom(tallReceipt)).toBeCloseTo(1025.6, 1);
	});

	it("falls back to whole for a photo with no size yet", () => {
		expect(fillWidthZoom({ ...tallReceipt, naturalWidth: 0 })).toBe(100);
	});

	it("fits the paper, not the photo, for a receipt shot on a table", () => {
		// A 3:4 photo is width-bound when whole in a 384 × 700 panel (100%);
		// a receipt covering 0.4 of its width takes 2.5× to span the panel.
		const tablePhoto = {
			naturalWidth: 1200,
			naturalHeight: 1600,
			panelWidth: 384,
			panelHeight: 700,
		};
		expect(fillWidthZoom(tablePhoto)).toBe(100);
		expect(fillWidthZoom(tablePhoto, 0.4)).toBeCloseTo(250);
	});

	it("zooms a landscape photo in to its paper too", () => {
		// Whole, the landscape photo already spans the panel; paper 0.9 of it wide takes 1/0.9.
		expect(
			fillWidthZoom(
				{
					naturalWidth: 1600,
					naturalHeight: 900,
					panelWidth: 622,
					panelHeight: 459,
				},
				0.9,
			),
		).toBeCloseTo(111.1, 1);
	});
});

describe("renderedSize", () => {
	it("is the object-contain size at 100", () => {
		const { width, height } = renderedSize(tallReceipt, 100);
		expect(height).toBeCloseTo(459);
		expect(width).toBeCloseTo((459 * 1206) / 9127);
	});

	it("spans the panel's width exactly at the fill-width zoom", () => {
		const { width } = renderedSize(tallReceipt, fillWidthZoom(tallReceipt));
		expect(width).toBeCloseTo(622);
	});

	it("keeps the aspect ratio at any zoom", () => {
		const { width, height } = renderedSize(tallReceipt, 437);
		expect(height / width).toBeCloseTo(9127 / 1206);
	});
});

describe("snapsTo", () => {
	it("snaps a release just either side of the target", () => {
		expect(snapsTo(103, 100)).toBe(true);
		expect(snapsTo(97, 100)).toBe(true);
	});

	it("leaves a release clearly away from the target alone", () => {
		expect(snapsTo(110, 100)).toBe(false);
		expect(snapsTo(900, 1025.6)).toBe(false);
	});
});

describe("heldZoom", () => {
	const shrunk = { ...tallReceipt, panelHeight: tallReceipt.panelHeight / 2 };

	it("keeps a zoomed-in photo the same size when only the height changes", () => {
		const held = heldZoom(437, tallReceipt, shrunk);
		expect(held).not.toBeNull();
		expect(renderedSize(shrunk, held ?? 0).width).toBeCloseTo(
			renderedSize(tallReceipt, 437).width,
		);
	});

	it("leaves fit width and whole to re-fit", () => {
		expect(heldZoom(null, tallReceipt, shrunk)).toBeNull();
		expect(heldZoom(100, tallReceipt, shrunk)).toBe(100);
	});

	it("never goes below whole when the panel grows back", () => {
		expect(heldZoom(110, shrunk, tallReceipt)).toBe(100);
	});

	it("leaves an unchanged height alone", () => {
		expect(heldZoom(437, tallReceipt, { ...tallReceipt })).toBe(437);
	});

	it("holds the size across a width jitter well under a pixel", () => {
		const jittered = { ...shrunk, panelWidth: shrunk.panelWidth + 0.01 };
		const held = heldZoom(437, tallReceipt, jittered) ?? 0;
		expect(renderedSize(jittered, held).width).toBeCloseTo(
			renderedSize(tallReceipt, 437).width,
		);
	});

	it("holds the size when the photo goes from height- to width-bound", () => {
		// Short enough to be height-bound, then tall enough to be width-bound.
		const wide = {
			naturalWidth: 1600,
			naturalHeight: 1200,
			panelWidth: 600,
			panelHeight: 300,
		};
		const tall = { ...wide, panelHeight: 800 };
		const held = heldZoom(250, wide, tall) ?? 0;
		expect(renderedSize(tall, held).width).toBeCloseTo(
			renderedSize(wide, 250).width,
		);
	});

	it("leaves a width change (a rotation) alone", () => {
		const rotated = { ...tallReceipt, panelWidth: 400, panelHeight: 300 };
		expect(heldZoom(437, tallReceipt, rotated)).toBe(437);
	});
});

describe("touchesOn", () => {
	const photo = new EventTarget();
	const field = new EventTarget();
	const panel = { contains: (node: unknown) => node === photo };
	const touch = (identifier: number, target: EventTarget) =>
		({ identifier, target }) as Touch;

	it("leaves out a finger resting elsewhere on the page", () => {
		const onPhoto = touch(1, photo);
		expect(touchesOn(panel, [touch(0, field), onPhoto])).toEqual([onPhoto]);
	});

	it("keeps both fingers of a pinch on the photo, in order", () => {
		const first = touch(1, photo);
		const second = touch(2, photo);
		expect(touchesOn(panel, [first, touch(0, field), second])).toEqual([
			first,
			second,
		]);
	});
});
