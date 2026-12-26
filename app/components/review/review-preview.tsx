import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
	detectPaperBounds,
	type PaperBounds,
	toLuminance,
} from "~/lib/paper-bounds";

interface ReviewPreviewProps {
	/** Cloudinary delivery URL of a screen-sized JPEG, or `null` if there is none. */
	previewUrl: string | null;
	filename: string;
	/** Below `lg`, as the photo `PinnedReceiptPhoto` pins: a third of the
	 * screen at rest, a quarter once pinned to its top, so the fields keep room
	 * beneath it. Left out, the panel is its plain `45vh`. */
	pinned?: PinnedSize;
}

/** See `ReviewPreviewProps.pinned`. */
export type PinnedSize = "rest" | "shrunk";

/** The panel's height below `lg`. The pinned sizes are in `svh`, so the
 * phone's collapsing toolbar never resizes them mid-scroll; only they ease,
 * so a window resize anywhere else re-fits at once, as it always did. */
const PANEL_HEIGHT: Record<PinnedSize | "plain", string> = {
	plain: "h-[45vh]",
	rest: "h-[33svh] max-lg:transition-[height] max-lg:duration-200 motion-reduce:transition-none",
	shrunk:
		"h-[25svh] max-lg:transition-[height] max-lg:duration-200 motion-reduce:transition-none",
};

/** How far apart, in px, two measured widths may be and still count as the
 * same — the fractional rect can jitter mid-transition. */
const SAME_WIDTH_PX = 0.5;

/** Every zoom is a percentage of the *whole-photo* size — 100% is the entire
 * photo inside the panel, 200% is twice that — so a pinch reads continuously
 * all the way from the smallest view with no jump in between. */
const WHOLE = 100;
/** How far a pinch may go, in panel widths — past this a 1200px preview is
 * only getting blurrier. */
const MAX_PANEL_WIDTHS = 4;
/** What a tap on the photo jumps to from fit-width, in panel widths. */
const TAP_PANEL_WIDTHS = 2;
/** A photo that already fills this close to the panel's width when whole
 * (a landscape shot) gets no "Whole receipt / Fit width" toggle: the two
 * would look the same. */
const TOGGLE_MIN_FILL = 105;
/** A pinch released within this fraction of whole or fit-width snaps onto it,
 * so a slightly loose release doesn't leave a sliver of scroll. */
const SNAP_RATIO = 1.05;
/** A two-finger release can fire a stray `click` on some mobile browsers; a
 * click that lands this soon after a pinch ends is ignored. */
const PINCH_CLICK_GUARD_MS = 400;
/** The long side, in px, of the downscaled copy the paper is found in —
 * tuned against the bench corpus, where it takes well under a millisecond. */
const PAPER_SCAN_SIZE = 128;

/** The image point that should stay under the same screen position across a
 * zoom-level change, expressed both as a fraction of the image (for after the
 * resize) and as the viewport coordinate it must land back on. */
interface PendingAnchor {
	fracX: number;
	fracY: number;
	viewportX: number;
	viewportY: number;
}

/** The photo's own pixel size and the panel's inner size — everything the
 * zoom geometry is derived from. `null` until the photo has loaded. */
interface Geometry {
	naturalWidth: number;
	naturalHeight: number;
	panelWidth: number;
	panelHeight: number;
}

interface Pinch {
	startDistance: number;
	startZoom: number;
	/** The midpoint at the previous `touchmove`, so a two-finger drag pans. */
	lastMid: { x: number; y: number };
}

type LoadStatus = "loading" | "loaded" | "error";

export function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/**
 * The fraction (0-1) along a rect's axis that `point` sits at, clamped to the
 * rect itself — e.g. a click near the left edge of the image returns a value
 * near 0. Falls back to the rect's center for a zero-size rect, which only
 * happens if this ever ran before the image has laid out.
 */
export function fractionAlong(
	point: number,
	rectStart: number,
	rectSize: number,
): number {
	return rectSize > 0 ? clamp((point - rectStart) / rectSize, 0, 1) : 0.5;
}

/**
 * The scroll offset that puts the point `fraction` of the way along a
 * `contentSize`-px axis back under `viewportPoint`, where `contentStart` is
 * the viewport position the content's own start would have at scroll 0. This
 * is the whole "don't jump" fix: called with the same fraction before and
 * after a zoom-level change, it reproduces whatever screen position that point
 * held before the resize, rather than leaving the browser's own (unrelated)
 * default scroll position in place.
 */
export function anchoredScrollOffset(
	fraction: number,
	contentSize: number,
	viewportPoint: number,
	contentStart: number,
): number {
	return fraction * contentSize - (viewportPoint - contentStart);
}

/**
 * The zoom at which the paper spans the panel's full width — the default view.
 * `paperWidth` is the paper's share of the photo's width: 1 (the default)
 * when the whole photo is the receipt, less for a receipt photographed on a
 * table. Never below 100 (whole): a photo that is already width-bound when
 * whole (landscape) stays whole; one that is height-bound, like a long thermal
 * roll that would otherwise be a thin, unreadable strip, zooms in.
 */
export function fillWidthZoom(geometry: Geometry, paperWidth = 1): number {
	const { naturalWidth, naturalHeight, panelWidth, panelHeight } = geometry;
	if (naturalWidth <= 0 || panelHeight <= 0 || paperWidth <= 0) return WHOLE;
	const fit = Math.min(panelWidth / naturalWidth, panelHeight / naturalHeight);
	return WHOLE * Math.max(1, panelWidth / (naturalWidth * fit * paperWidth));
}

/** The photo's rendered size at `zoom` — the whole-photo (object-contain)
 * size, scaled. */
export function renderedSize(
	geometry: Geometry,
	zoom: number,
): { width: number; height: number } {
	const { naturalWidth, naturalHeight, panelWidth, panelHeight } = geometry;
	const fit = Math.min(panelWidth / naturalWidth, panelHeight / naturalHeight);
	return {
		width: naturalWidth * fit * (zoom / WHOLE),
		height: naturalHeight * fit * (zoom / WHOLE),
	};
}

/** Whether a released pinch should snap onto `target` — it ended within
 * {@link SNAP_RATIO} of it, either side. */
export function snapsTo(zoom: number, target: number): boolean {
	return zoom < target * SNAP_RATIO && zoom > target / SNAP_RATIO;
}

/**
 * The zoom that keeps a zoomed-in photo the same size on screen when only the
 * panel's height changes — the pinned strip shrinking or growing back — so
 * just the window onto it moves. Whole and fit-width (`null`) stay what they
 * are and re-fit; anything else is rescaled, since every zoom is a share of
 * the whole-photo size and that follows the panel's height. Growing back
 * never goes below whole, so a photo zoomed only a little past whole in the
 * shrunk panel comes back at whole, not its old size. A width change
 * (a rotation) re-fits as before.
 */
export function heldZoom(
	setting: number | null,
	previous: Geometry,
	next: Geometry,
): number | null {
	if (setting === null || setting === WHOLE) return setting;
	if (
		Math.abs(previous.panelWidth - next.panelWidth) > SAME_WIDTH_PX ||
		previous.panelHeight === next.panelHeight
	) {
		return setting;
	}
	const before = renderedSize(previous, setting).width;
	const atWhole = renderedSize(next, WHOLE).width;
	return atWhole > 0 ? Math.max(WHOLE, (WHOLE * before) / atWhole) : setting;
}

/**
 * Where the receipt sits inside the loaded photo, read off a small downscaled
 * copy — see `detectPaperBounds`. `null` when there is no clear paper to fit
 * to, or when the canvas can't be read (a photo served without CORS taints
 * it); either way the view falls back to fitting the whole photo.
 */
function readPaperBounds(img: HTMLImageElement): PaperBounds | null {
	const scale =
		PAPER_SCAN_SIZE / Math.max(img.naturalWidth, img.naturalHeight, 1);
	const width = Math.max(1, Math.round(img.naturalWidth * scale));
	const height = Math.max(1, Math.round(img.naturalHeight * scale));
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) return null;
	try {
		context.drawImage(img, 0, 0, width, height);
		const { data } = context.getImageData(0, 0, width, height);
		return detectPaperBounds(toLuminance(data), width, height);
	} catch {
		return null;
	}
}

/**
 * The touches that started on `panel`. An event's own `touches` lists every
 * finger on the screen, so a thumb resting on the fields below would otherwise
 * count as half of a pinch.
 */
export function touchesOn(
	panel: Pick<Node, "contains">,
	touches: ArrayLike<Touch>,
): Touch[] {
	return Array.from(touches).filter((touch) =>
		panel.contains(touch.target as Node),
	);
}

function touchDistance([a, b]: Touch[]): number {
	return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

function touchMidpoint([a, b]: Touch[]): { x: number; y: number } {
	return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
}

/**
 * The uploaded receipt, shown beside the fields it was extracted into, so a
 * price can be checked against the paper without leaving the page.
 *
 * It opens at the panel's width, not the whole photo: a long thermal roll
 * shrunk to fit a box is a thin strip nobody can read, while at full width it
 * reads straight away and scrolls inside the panel. "Width" is the paper's,
 * not the photo's, whenever the receipt can be found inside it — a phone shot
 * of a receipt on a table is mostly table — and the view opens on the paper's
 * top-left corner. "Whole receipt" toggles to
 * the entire photo and back; a pinch or a tap zooms further for faded print;
 * "Open" is the way out to the full file in a new tab.
 *
 * Every zoom change — the toggle, a tap on the photo, a two-finger pinch —
 * keeps one image point fixed on screen (the tap point, the pinch midpoint,
 * or the panel's own center for the toggle) rather than jumping the image to
 * whatever its default scroll position happens to be at the new size.
 *
 * The panel is a fixed `h-`/`lg:h-`, not a `max-h-`, so nothing below it
 * moves when the photo loads or zooms — and a long receipt can't push the
 * fields below it (on a phone) thousands of pixels down the page. Pinned, it
 * shrinks from a third of the screen to a quarter with an ease, and a
 * zoomed-in photo keeps its size through it (see `heldZoom`). The pinning
 * itself is `PinnedReceiptPhoto`'s.
 *
 * The URL is built server-side and handed down — `CLOUDINARY_CLOUD_NAME` never
 * reaches the browser.
 *
 * It reports no intrinsic width of its own (`contain-inline-size`), so its
 * parent must give it one — a grid cell or a block, not a flex row or an
 * inline-block, where it would collapse to nothing.
 */
export function ReviewPreview({
	previewUrl,
	filename,
	pinned,
}: ReviewPreviewProps) {
	if (!previewUrl) {
		return (
			// `contain-inline-size` for the filename, as in `ZoomablePreview`.
			<div className="flex flex-col gap-3 contain-inline-size">
				<div className="rounded-box border border-base-content/20 bg-wash px-4 py-6 text-sm text-base-content/70">
					No preview for this file.
				</div>
				<span className="min-w-0 truncate font-mono text-xs text-base-content/70">
					{filename}
				</span>
			</div>
		);
	}
	// Keyed so a different photo starts over — fit-width, loading — rather than
	// inheriting the last one's zoom and load state.
	return (
		<ZoomablePreview
			key={previewUrl}
			previewUrl={previewUrl}
			filename={filename}
			pinned={pinned}
		/>
	);
}

function ZoomablePreview({
	previewUrl,
	filename,
	pinned,
}: {
	previewUrl: string;
	filename: string;
	pinned: PinnedSize | undefined;
}) {
	// `null` is "fit width" — the default — kept symbolic rather than as a
	// number so it follows the panel through a rotation or resize.
	const [zoomSetting, setZoomSetting] = useState<number | null>(null);
	const [status, setStatus] = useState<LoadStatus>("loading");
	const [geometry, setGeometry] = useState<Geometry | null>(null);
	const [paper, setPaper] = useState<PaperBounds | null>(null);
	const containerRef = useRef<HTMLDivElement>(null);
	const imgRef = useRef<HTMLImageElement>(null);
	const pendingAnchor = useRef<PendingAnchor | null>(null);
	// The touch listeners are attached once, natively (React's own touch
	// handlers are passive, so they can't stop the page from pinch-zooming);
	// they read the live zoom through refs rather than a stale closure.
	const zoomRef = useRef(WHOLE);
	const fillWidthRef = useRef(WHOLE);
	const pinchRef = useRef<Pinch | null>(null);
	const pinchEndedAt = useRef(0);
	// The last measurement, for `heldZoom` — `measure` runs from a
	// `ResizeObserver` set up once, so it reads these through refs. Only a
	// pinned panel holds its zoom; any other re-fits on resize, as before.
	const geometryRef = useRef<Geometry | null>(null);
	const pinnedRef = useRef(pinned);
	// The first fitted view scrolls to the paper's top; later fit-width
	// changes (a rotation, the toggle) only line its left edge up again.
	const openedOnPaper = useRef(false);

	const fillWidth = geometry
		? fillWidthZoom(geometry, paper ? paper.right - paper.left : 1)
		: WHOLE;
	const zoom = zoomSetting ?? fillWidth;
	const zoomedIn = zoom > fillWidth + 0.5;
	const showingWhole = zoom === WHOLE;
	const size = geometry ? renderedSize(geometry, zoom) : null;
	const ready = status === "loaded" && geometry !== null;

	/** Measures the panel's inner size alongside the photo's own pixel size.
	 * The width leaves out the reserved scrollbar gutter (see the panel's
	 * `scrollbar-gutter`), so a fit-width photo never overflows sideways; the height is the
	 * border box minus the border, so a horizontal scrollbar appearing once
	 * zoomed doesn't count as a resize. Both come off the fractional rect, not
	 * `clientWidth`: a rounded-up integer could size the photo a
	 * fraction of a pixel past the panel and give it a scrollbar. */
	function measure() {
		const container = containerRef.current;
		const img = imgRef.current;
		if (!container || !img || img.naturalWidth === 0) return;
		const rect = container.getBoundingClientRect();
		const border = container.clientLeft;
		const gutter = container.offsetWidth - container.clientWidth - 2 * border;
		const next = {
			naturalWidth: img.naturalWidth,
			naturalHeight: img.naturalHeight,
			panelWidth: rect.width - 2 * border - gutter,
			panelHeight: rect.height - 2 * container.clientTop,
		};
		const previous = geometryRef.current;
		geometryRef.current = next;
		setGeometry(next);
		if (previous && pinnedRef.current) {
			setZoomSetting((setting) => heldZoom(setting, previous, next));
		}
	}

	function handleLoad() {
		setStatus("loaded");
		if (imgRef.current) setPaper(readPaperBounds(imgRef.current));
		measure();
	}

	// A server-rendered `<img>` can finish loading before React hydrates and
	// attaches `onLoad`, which would leave the skeleton up forever.
	// biome-ignore lint/correctness/useExhaustiveDependencies: mount-only check; `handleLoad` only reads refs and setters.
	useLayoutEffect(() => {
		const img = imgRef.current;
		if (!img?.complete) return;
		if (img.naturalWidth > 0) handleLoad();
		else setStatus("error");
	}, []);

	// Re-measure when the panel itself resizes (rotation, window resize). The
	// border box is observed, which a scrollbar appearing inside can't change.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `measure` only reads refs and a setter.
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		const observer = new ResizeObserver(() => measure());
		observer.observe(container, { box: "border-box" });
		return () => observer.disconnect();
	}, []);

	useLayoutEffect(() => {
		zoomRef.current = zoom;
		fillWidthRef.current = fillWidth;
		pinnedRef.current = pinned;
	});

	/** Scrolls so the anchored image point lands back on its viewport point.
	 * The image's own current rect gives where its start sits at scroll 0,
	 * which covers the panel border and the centering margin alike. */
	function applyAnchor(anchor: PendingAnchor) {
		const container = containerRef.current;
		const img = imgRef.current;
		if (!container || !img) return;
		const imgRect = img.getBoundingClientRect();
		container.scrollLeft = clamp(
			anchoredScrollOffset(
				anchor.fracX,
				imgRect.width,
				anchor.viewportX,
				imgRect.left + container.scrollLeft,
			),
			0,
			container.scrollWidth - container.clientWidth,
		);
		container.scrollTop = clamp(
			anchoredScrollOffset(
				anchor.fracY,
				imgRect.height,
				anchor.viewportY,
				imgRect.top + container.scrollTop,
			),
			0,
			container.scrollHeight - container.clientHeight,
		);
	}

	// Runs after the new zoom's layout lands but before the browser paints, so
	// the scroll correction below is never visible as its own frame — a plain
	// `useEffect` would flash the browser's own (wrong) default scroll position
	// first.
	// biome-ignore lint/correctness/useExhaustiveDependencies: must re-run on every zoom change and once the paper is found; `applyAnchor` only reads refs, and `geometry`/`zoomSetting` only change alongside `zoom`.
	useLayoutEffect(() => {
		const anchor = pendingAnchor.current;
		pendingAnchor.current = null;
		if (anchor) applyAnchor(anchor);
		// At fit width the paper exactly spans the panel, so there is only one
		// right horizontal scroll: its left edge. The anchor's is overridden.
		const container = containerRef.current;
		const img = imgRef.current;
		if (!paper || zoomSetting !== null || !geometry || !container || !img) {
			return;
		}
		const rendered = img.getBoundingClientRect();
		container.scrollLeft = clamp(
			paper.left * rendered.width,
			0,
			container.scrollWidth - container.clientWidth,
		);
		if (!openedOnPaper.current) {
			openedOnPaper.current = true;
			container.scrollTop = clamp(
				paper.top * rendered.height,
				0,
				container.scrollHeight - container.clientHeight,
			);
		}
	}, [zoom, paper]);

	/**
	 * Changes the zoom level while keeping the image point under `from` — or
	 * the panel's own center, for the toggle — landing under `to` (the
	 * same point unless a two-finger drag moved it). The image's rect is its
	 * rendered photo exactly, since the photo is sized to its own aspect ratio
	 * rather than letterboxed inside a box.
	 */
	function zoomTo(
		next: number | null,
		from?: { x: number; y: number },
		to: { x: number; y: number } | undefined = from,
	) {
		const container = containerRef.current;
		const img = imgRef.current;
		if (!container || !img) return;
		const containerRect = container.getBoundingClientRect();
		const imgRect = img.getBoundingClientRect();
		const center = {
			x: containerRect.left + containerRect.width / 2,
			y: containerRect.top + containerRect.height / 2,
		};
		const start = from ?? center;
		const end = to ?? center;
		const anchor = {
			fracX: fractionAlong(start.x, imgRect.left, imgRect.width),
			fracY: fractionAlong(start.y, imgRect.top, imgRect.height),
			viewportX: end.x,
			viewportY: end.y,
		};
		if ((next ?? fillWidthRef.current) === zoomRef.current) {
			// No re-render coming to run the layout effect — a pure pan.
			applyAnchor(anchor);
			return;
		}
		pendingAnchor.current = anchor;
		setZoomSetting(next);
	}

	// Two-finger pinch to zoom the photo, not the page. `touch-action` on the
	// panel already tells the browser not to pinch-zoom there; cancelling the
	// two-finger `touchmove` covers browsers that ignore it, and it stops the
	// browser's own two-finger scroll so the drag is tracked here instead.
	// Only fingers on the photo count: with one on it and one elsewhere on the
	// page, neither the photo nor the page zooms.
	// biome-ignore lint/correctness/useExhaustiveDependencies: attached once; reads live values through refs.
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const onPhoto = (event: TouchEvent) => touchesOn(container, event.touches);
		let fingersOnPhoto = 0;

		function onTouchStart(event: TouchEvent) {
			const touches = onPhoto(event);
			fingersOnPhoto = touches.length;
			if (touches.length !== 2) return;
			if (event.cancelable) event.preventDefault();
			pinchRef.current = {
				startDistance: touchDistance(touches),
				startZoom: zoomRef.current,
				lastMid: touchMidpoint(touches),
			};
		}

		function onTouchMove(event: TouchEvent) {
			const pinch = pinchRef.current;
			if (!pinch) return;
			const touches = onPhoto(event);
			// A third finger ends the pinch rather than pausing it — resuming
			// later from a stale midpoint would jump the photo.
			if (touches.length !== 2) {
				pinchRef.current = null;
				return;
			}
			if (event.cancelable) event.preventDefault();
			const mid = touchMidpoint(touches);
			const next = clamp(
				(pinch.startZoom * touchDistance(touches)) /
					Math.max(1, pinch.startDistance),
				WHOLE,
				MAX_PANEL_WIDTHS * fillWidthRef.current,
			);
			zoomTo(next, pinch.lastMid, mid);
			pinch.lastMid = mid;
		}

		function onTouchEnd(event: TouchEvent) {
			fingersOnPhoto = onPhoto(event).length;
			if (!pinchRef.current || fingersOnPhoto >= 2) return;
			pinchRef.current = null;
			pinchEndedAt.current = performance.now();
			// Whichever of the two is nearer (by ratio) — their snap windows
			// overlap for a photo only just past `TOGGLE_MIN_FILL`.
			const released = zoomRef.current;
			const fill = fillWidthRef.current;
			const nearerWhole = released / WHOLE < fill / released;
			if (nearerWhole && snapsTo(released, WHOLE)) zoomTo(WHOLE);
			else if (snapsTo(released, fill)) zoomTo(null);
			else if (snapsTo(released, WHOLE)) zoomTo(WHOLE);
		}

		// Safari's own pinch gesture events — cancelling them is what stops
		// an iOS page zoom where `touch-action` alone doesn't. Heard on the
		// document, since a gesture with one finger off the photo may not be
		// sent to the panel. A Mac trackpad pinch over the photo sends no
		// touches, only its target. Anywhere else the pinch is the page's.
		const onGesture = (event: Event) => {
			if (fingersOnPhoto > 0 || container.contains(event.target as Node)) {
				event.preventDefault();
			}
		};

		const active = { passive: false };
		container.addEventListener("touchstart", onTouchStart, active);
		container.addEventListener("touchmove", onTouchMove, active);
		container.addEventListener("touchend", onTouchEnd);
		container.addEventListener("touchcancel", onTouchEnd);
		document.addEventListener("gesturestart", onGesture, active);
		document.addEventListener("gesturechange", onGesture, active);
		return () => {
			container.removeEventListener("touchstart", onTouchStart);
			container.removeEventListener("touchmove", onTouchMove);
			container.removeEventListener("touchend", onTouchEnd);
			container.removeEventListener("touchcancel", onTouchEnd);
			document.removeEventListener("gesturestart", onGesture);
			document.removeEventListener("gesturechange", onGesture);
		};
	}, []);

	// Shown while loading too (most receipts are tall), then dropped for a
	// photo whose whole and fit-width views would look the same.
	const showToggle = !geometry || fillWidth >= TOGGLE_MIN_FILL;

	return (
		// `contain-inline-size`: under `lg` the page grid's single column is
		// `auto`, so anything with a wide intrinsic size widens it past the
		// screen. Here that's the zoomed photo, which is sized in px and would
		// otherwise feed back into the panel it's measured against on every
		// zoom step, and a long filename (a PDF's often is), which `truncate`
		// clips but still counts at its full width.
		<div className="flex flex-col gap-3 contain-inline-size">
			<div className="relative">
				<div
					ref={containerRef}
					className={`${PANEL_HEIGHT[pinned ?? "plain"]} min-h-40 touch-pan-x touch-pan-y overflow-auto [scrollbar-gutter:stable] overscroll-contain rounded-box border border-hairline bg-base-100 lg:h-[75vh]`}
				>
					<button
						type="button"
						disabled={!ready}
						className={`flex min-h-full w-full ${zoomedIn ? "cursor-zoom-out" : "cursor-zoom-in"}`}
						aria-label={
							zoomedIn ? "Zoom out to fit width" : `Zoom in on ${filename}`
						}
						onClick={(e) => {
							if (
								performance.now() - pinchEndedAt.current <
								PINCH_CLICK_GUARD_MS
							) {
								return;
							}
							if (zoomedIn) {
								zoomTo(null);
								return;
							}
							// A keyboard- or AT-triggered click carries `detail: 0`
							// (a real pointer click always has `detail >= 1`) and
							// `clientX`/`clientY` of 0 — anchoring on that would
							// zoom into the image's top-left corner instead of
							// preserving a sensible position, so fall back to the
							// same center-anchor the toggle uses.
							zoomTo(
								TAP_PANEL_WIDTHS * fillWidth,
								e.detail === 0 ? undefined : { x: e.clientX, y: e.clientY },
							);
						}}
					>
						{/* Until the photo's size is known it fills the panel with
						    `object-contain`; after, it's sized explicitly so every
						    zoom level — whole included — is the same layout,
						    centered by `m-auto` while smaller than the panel. */}
						<img
							ref={imgRef}
							// Lets `readPaperBounds` read the pixels back off a
							// canvas. Cloudinary answers every delivery with
							// `Access-Control-Allow-Origin: *`.
							crossOrigin="anonymous"
							src={previewUrl}
							loading="eager"
							alt={`Receipt ${filename}`}
							onLoad={handleLoad}
							onError={() => setStatus("error")}
							className={
								size
									? "m-auto max-w-none shrink-0"
									: "h-full w-full object-contain"
							}
							style={
								size ? { width: size.width, height: size.height } : undefined
							}
						/>
					</button>
				</div>

				{status === "loading" && (
					<output className="skeleton absolute inset-0 grid place-items-center rounded-box">
						<span className="loading loading-spinner loading-md text-base-content/40" />
						<span className="sr-only">Loading the receipt photo…</span>
					</output>
				)}
				{status === "error" && (
					<div className="absolute inset-0 grid place-items-center rounded-box border border-base-content/20 bg-wash px-4 text-center text-sm text-base-content/70">
						Couldn't load the preview. Use Open to view the file.
					</div>
				)}
			</div>

			<div className="flex items-center justify-between gap-3">
				<span className="min-w-0 truncate font-mono text-xs text-base-content/70">
					{filename}
				</span>
				{/* Unsized (40px) buttons under `lg`, stretched to a 44px touch
				    target; the compact `btn-xs` only where the side-by-side
				    desktop layout is. */}
				<div className="join shrink-0">
					{showToggle && (
						<button
							type="button"
							className="btn join-item max-lg:h-11 lg:btn-xs"
							disabled={!ready}
							onClick={() => zoomTo(showingWhole ? null : WHOLE)}
						>
							{/* Both labels share one grid cell, the idle one
							    invisible, so the button keeps the longer label's
							    width and "Open" beside it never shifts. */}
							<span className="grid">
								<span
									className={`col-start-1 row-start-1 ${showingWhole ? "invisible" : ""}`}
								>
									Whole receipt
								</span>
								<span
									className={`col-start-1 row-start-1 ${showingWhole ? "" : "invisible"}`}
								>
									Fit width
								</span>
							</span>
						</button>
					)}
					<a
						className="btn join-item max-lg:h-11 lg:btn-xs"
						href={previewUrl}
						target="_blank"
						rel="noreferrer"
					>
						Open
					</a>
				</div>
			</div>
		</div>
	);
}
