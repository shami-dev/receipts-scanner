/**
 * The input classes routing is defined over.
 *
 * The critical property: **a class is computed from the input alone** — the
 * file's type, its text layer, its pixel dimensions — and never from a gold
 * file's `strata`. A router that needed `strata` could not run in
 * production, where nothing has been labelled yet, so scoring it against
 * gold would measure a strategy that cannot exist. The gold strata remain
 * the *reporting* axis (`byStratum` in every run report); these classes are
 * the *routing* axis, and `results/routing.md` prints how the two line up
 * so a mismatch is visible rather than assumed away.
 *
 * Thresholds are deliberately set in the empty gaps between this corpus's
 * two populations rather than fitted to their means — see the constants
 * below. A boundary drawn through open space keeps a slightly different
 * future receipt on the same side as its neighbours.
 */

import type { PreparedInput } from "./prep";

export const INPUT_CLASSES = [
	/** A PDF with a usable embedded text layer — the cheap text path, no pixels needed. */
	"pdf-text-layer",
	/** A PDF with no text layer: a scan or a rendered image in a PDF wrapper. Absent from this corpus. */
	"pdf-no-text-layer",
	/** A rendered app-share screenshot: narrow, extremely tall, synthetic pixels. */
	"tall-narrow-render",
	/** A phone photo of a paper receipt at full sensor resolution. */
	"large-photo",
	/** Any other image — a downscaled photo, a small crop, a screenshot of one item. */
	"small-image",
] as const;

export type InputClass = (typeof INPUT_CLASSES)[number];

/**
 * Height/width at or above which an image is a rendered app-share strip
 * rather than a photograph. This corpus's app-share PNGs sit at 7.6-8.6 and
 * every photo at 0.75-1.33, so the boundary is drawn through a wide empty
 * band, not between two adjacent observations.
 */
export const TALL_ASPECT_RATIO = 4;

/**
 * Megapixels at or above which an image is a full-resolution capture rather
 * than something already reduced. This corpus's photos are 12.2 MP and 24.5
 * MP; a provider-downscaled or hand-cropped image lands well below.
 */
export const LARGE_PHOTO_MEGAPIXELS = 8;

/**
 * Classifies a prepared input. **Call this on the `raw` prep**, which only
 * decodes HEIC and probes a PDF's text layer: `downscale-fit`, `tiled` and
 * `cropped` all rewrite the very dimensions the classes are defined over, so
 * classifying a resized input would let the routing decision depend on the
 * prep it is supposed to be choosing. `routed-run.ts` is what guarantees
 * this — it classifies once from `raw` and only then applies the prep the
 * table names.
 *
 * Total by construction: an image whose dimensions could not be read falls
 * through to `small-image`, which routes to the general-purpose config
 * rather than to a specialist chosen on evidence that does not apply.
 */
export function classifyInput(input: PreparedInput): InputClass {
	if (input.kind === "pdf") {
		return input.textLayer ? "pdf-text-layer" : "pdf-no-text-layer";
	}

	const { width, height } = input;
	if (width === undefined || height === undefined || width === 0) {
		return "small-image";
	}

	if (height / width >= TALL_ASPECT_RATIO) return "tall-narrow-render";
	if ((width * height) / 1e6 >= LARGE_PHOTO_MEGAPIXELS) return "large-photo";
	return "small-image";
}
