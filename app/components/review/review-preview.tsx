import { useLayoutEffect, useRef, useState } from "react";
import {
	MagnifyingGlassMinusIcon,
	MagnifyingGlassPlusIcon,
} from "~/components/icons";

interface ReviewPreviewProps {
	/** Cloudinary delivery URL of a screen-sized JPEG, or `null` if there is none. */
	previewUrl: string | null;
	filename: string;
}

const MIN_ZOOM = 100;
const MAX_ZOOM = 400;
const ZOOM_STEP = 50;
/** What a click on the photo itself jumps straight to. */
const CLICK_ZOOM = 300;

/** The image point that should stay under the same screen position across a
 * zoom-level change, expressed both as a fraction of the image (for after the
 * resize) and as the viewport coordinate it must land back on. */
interface PendingAnchor {
	fracX: number;
	fracY: number;
	viewportX: number;
	viewportY: number;
}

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
 * `contentSize`-px axis back under `viewportPoint`, measured against the
 * scroll container's own `containerStart` edge. This is the whole "don't
 * jump" fix: called with the same fraction before and after a zoom-level
 * change, it reproduces whatever screen position that point held before the
 * resize, rather than leaving the browser's own (unrelated) default scroll
 * position in place.
 */
export function anchoredScrollOffset(
	fraction: number,
	contentSize: number,
	viewportPoint: number,
	containerStart: number,
): number {
	return fraction * contentSize - (viewportPoint - containerStart);
}

/**
 * The uploaded receipt, shown beside the fields it was extracted into, so a
 * price can be checked against the paper without leaving the page.
 *
 * The design replaces the old binary Zoom/Fit toggle with a `join` of − / 100% /
 * + / Open. At 100% the image fits the panel width; above it the image takes its
 * own width inside a scroll container, the same escape hatch the old component
 * used for a tall thermal roll. "Open" is the way out to the full file in a new
 * tab — the one thing a zoom slider cannot give you on a phone photo.
 *
 * Every zoom change — the `+`/`−` buttons and a click on the photo alike —
 * keeps one image point fixed on screen (the click point for a click, the
 * panel's own center for a button) rather than jumping the image to whatever
 * its default scroll position happens to be at the new size.
 *
 * The URL is built server-side and handed down — `CLOUDINARY_CLOUD_NAME` never
 * reaches the browser.
 */
export function ReviewPreview({ previewUrl, filename }: ReviewPreviewProps) {
	const [zoom, setZoom] = useState(MIN_ZOOM);
	const fitted = zoom === MIN_ZOOM;
	const containerRef = useRef<HTMLDivElement>(null);
	const imgRef = useRef<HTMLImageElement>(null);
	const pendingAnchor = useRef<PendingAnchor | null>(null);

	// Runs after the new zoom's layout lands but before the browser paints, so
	// the scroll correction below is never visible as its own frame — a plain
	// `useEffect` would flash the browser's own (wrong) default scroll position
	// first.
	useLayoutEffect(() => {
		const anchor = pendingAnchor.current;
		pendingAnchor.current = null;
		const container = containerRef.current;
		const img = imgRef.current;
		if (!anchor || !container || !img || zoom === MIN_ZOOM) return;

		const containerRect = container.getBoundingClientRect();
		container.scrollLeft = clamp(
			anchoredScrollOffset(
				anchor.fracX,
				img.offsetWidth,
				anchor.viewportX,
				containerRect.left,
			),
			0,
			container.scrollWidth - container.clientWidth,
		);
		container.scrollTop = clamp(
			anchoredScrollOffset(
				anchor.fracY,
				img.offsetHeight,
				anchor.viewportY,
				containerRect.top,
			),
			0,
			container.scrollHeight - container.clientHeight,
		);
	}, [zoom]);

	/**
	 * Changes the zoom level while keeping whatever image point sat under
	 * `viewportPoint` — or the panel's own center, for the +/- buttons — at
	 * that same screen position. Fitted (100%) has no scroll state of its own
	 * to preserve, so it's left to its usual centered `object-contain` layout.
	 */
	function zoomTo(next: number, viewportPoint?: { x: number; y: number }) {
		const container = containerRef.current;
		const img = imgRef.current;
		if (container && img && next !== MIN_ZOOM) {
			const containerRect = container.getBoundingClientRect();
			const imgRect = img.getBoundingClientRect();
			const point = viewportPoint ?? {
				x: containerRect.left + containerRect.width / 2,
				y: containerRect.top + containerRect.height / 2,
			};
			pendingAnchor.current = {
				fracX: fractionAlong(point.x, imgRect.left, imgRect.width),
				fracY: fractionAlong(point.y, imgRect.top, imgRect.height),
				viewportX: point.x,
				viewportY: point.y,
			};
		}
		setZoom(next);
	}

	return (
		<div className="flex flex-col gap-3">
			{previewUrl ? (
				<div className="group relative">
					<div
						ref={containerRef}
						className="max-h-[45vh] min-h-40 overflow-auto rounded-box border border-hairline bg-base-100 lg:max-h-[75vh]"
					>
						<button
							type="button"
							className={`block w-full ${fitted ? "cursor-zoom-in" : "cursor-zoom-out"}`}
							aria-label={fitted ? `Zoom in on ${filename}` : "Zoom out to fit"}
							onClick={(e) => {
								if (!fitted) {
									zoomTo(MIN_ZOOM);
									return;
								}
								// A keyboard- or AT-triggered click carries `detail: 0`
								// (a real pointer click always has `detail >= 1`) and
								// `clientX`/`clientY` of 0 — anchoring on that would
								// zoom into the image's top-left corner instead of
								// preserving a sensible position, so fall back to the
								// same center-anchor the +/- buttons use.
								zoomTo(
									CLICK_ZOOM,
									e.detail === 0 ? undefined : { x: e.clientX, y: e.clientY },
								);
							}}
						>
							<img
								ref={imgRef}
								src={previewUrl}
								loading="eager"
								alt={`Scan of ${filename}`}
								className={
									fitted
										? "mx-auto max-h-[45vh] w-full object-contain lg:max-h-[75vh]"
										: "max-w-none"
								}
								style={fitted ? undefined : { width: `${zoom}%` }}
							/>
						</button>
					</div>
					{/* Positioned against the outer wrapper, not the scrolling
					    container, so it stays centered in the visible viewport
					    rather than scrolling away with the photo. */}
					<div
						aria-hidden
						className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100"
					>
						<span className="rounded-full bg-base-100/90 p-2 text-base-content/70 shadow-lg">
							{fitted ? (
								<MagnifyingGlassPlusIcon className="h-5 w-5" />
							) : (
								<MagnifyingGlassMinusIcon className="h-5 w-5" />
							)}
						</span>
					</div>
				</div>
			) : (
				<div className="rounded-box border border-hairline bg-base-200/50 px-4 py-6 text-sm text-base-content/70">
					No preview available for this file — the fields beside it are still
					the extraction of the receipt you uploaded.
				</div>
			)}

			<div className="flex items-center justify-between gap-3">
				<span className="min-w-0 truncate font-mono text-xs text-base-content/70">
					{filename}
				</span>
				{previewUrl && (
					<div className="join">
						<button
							type="button"
							className="btn btn-xs join-item"
							aria-label="Zoom out"
							disabled={zoom <= MIN_ZOOM}
							onClick={() => zoomTo(Math.max(MIN_ZOOM, zoom - ZOOM_STEP))}
						>
							−
						</button>
						<button
							type="button"
							className="btn btn-xs join-item"
							aria-label="Fit to panel"
							onClick={() => zoomTo(MIN_ZOOM)}
						>
							{zoom}%
						</button>
						<button
							type="button"
							className="btn btn-xs join-item"
							aria-label="Zoom in"
							disabled={zoom >= MAX_ZOOM}
							onClick={() => zoomTo(Math.min(MAX_ZOOM, zoom + ZOOM_STEP))}
						>
							+
						</button>
						<a
							className="btn btn-xs join-item"
							href={previewUrl}
							target="_blank"
							rel="noreferrer"
						>
							Open
						</a>
					</div>
				)}
			</div>

			<p className="text-xs text-base-content/70">
				The photo stays put while you scroll the form.
			</p>
		</div>
	);
}
