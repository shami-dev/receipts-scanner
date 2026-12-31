import { useEffect, useRef, useState } from "react";
import { ReviewPreview } from "~/components/review/review-preview";

interface PinnedReceiptPhotoProps {
	previewUrl: string | null;
	filename: string;
	/** For a page that scrolls back to the photo (see `scrollToPhoto`). */
	id?: string;
}

/** Where the strip pins: under `lg` (Tailwind's `max-lg`), on a screen at
 * least 32rem tall — the same test as the `max-lg:[@media(min-height:32rem)]`
 * classes below and in `belowPinnedPhoto`; change one, change all. */
const PINNABLE = "(width < 64rem) and (min-height: 32rem)";

/**
 * For the fields column beside a `PinnedReceiptPhoto`: while the photo is
 * pinned, a focused field (a tap, or Tab) scrolls clear of the strip rather
 * than under it. The strip is the shrunk panel's 25svh (never under its
 * `min-h-40`) plus its controls row, insets and hairline (about 5rem), plus
 * room for the field's own label above it. The save bar is left out: it is
 * pinned to the bottom, so its buttons never need to clear the top. Nothing
 * when there is no photo to pin.
 */
export function belowPinnedPhoto(previewUrl: string | null): string {
	return previewUrl
		? "max-lg:[@media(min-height:32rem)]:[&_:is(input,select,textarea,button):not([data-save-bar]_*)]:scroll-mt-[calc(max(25svh,10rem)+7.5rem+var(--head))]"
		: "";
}

/**
 * For an item the page scrolls to by itself: its top lands just below the
 * pinned strip, or below the screen's edge where nothing is pinned. The strip
 * is measured as in `belowPinnedPhoto`.
 */
export function clearOfPinnedPhoto(previewUrl: string | null): string {
	return previewUrl
		? "scroll-mt-4 wide:scroll-mt-20 max-lg:[@media(min-height:32rem)]:scroll-mt-[calc(max(25svh,10rem)+6rem+var(--head))]"
		: "scroll-mt-4 wide:scroll-mt-20";
}

/**
 * The receipt photo on the two editors, kept in view while the fields scroll
 * so a price can be checked against the paper without scrolling back up.
 *
 * Beside the fields from `lg`, it sticks just below the top. Under `lg` it sits
 * above them at a third of the screen to read the receipt by, and once a
 * scroll carries it to the screen's top edge it pins there and shrinks to a
 * quarter (`ReviewPreview`'s `pinned`), so the item being checked has room
 * beneath it. Scrolling back up past its place lets it go and grow back. It
 * pins on a solid strip that bleeds out to the page's own inset (`px-3`,
 * `sm:px-4` in the app layout), with a hairline underneath — the fields pass
 * cleanly beneath it instead of showing through the gaps around the rounded
 * panel. `-mt-3 pt-3` gives the panel the same breathing room from the
 * screen's edge when pinned without moving it at rest.
 *
 * Not on a screen under 32rem tall (a phone on its side), where the strip
 * would leave the fields almost no room — there the photo scrolls with the
 * page, as before.
 *
 * Only a photo is pinned: "No preview for this file." isn't worth the room, so
 * it keeps the plain desktop-only stickiness.
 *
 * It stays pinned for as long as its parent (the editor's page grid, photo and
 * fields together) is on screen, so it must be a direct child of that grid.
 */
export function PinnedReceiptPhoto({
	previewUrl,
	filename,
	id,
}: PinnedReceiptPhotoProps) {
	if (!previewUrl) {
		return (
			<div id={id} className="lg:sticky lg:top-20">
				<ReviewPreview previewUrl={previewUrl} filename={filename} />
			</div>
		);
	}
	return <PinnedStrip previewUrl={previewUrl} filename={filename} id={id} />;
}

function PinnedStrip({
	previewUrl,
	filename,
	id,
}: {
	previewUrl: string;
	filename: string;
	id?: string;
}) {
	const stripRef = useRef<HTMLDivElement>(null);
	const [shrunk, setShrunk] = useState(false);

	// Pinned is sitting under what covers the screen's top; at rest it's
	// lower down. Read
	// off the strip's own position, so it never disagrees with what `sticky`
	// actually did — after a scroll, and after a resize, which can move it
	// without one. Unchanged readings don't re-render (same state value).
	useEffect(() => {
		const strip = stripRef.current;
		if (!strip) return;
		const pinnable = window.matchMedia(PINNABLE);
		// `top-(--head)`: the header's lower edge where it stays, else 0.
		const update = () =>
			setShrunk(
				pinnable.matches &&
					strip.getBoundingClientRect().top <
						Number.parseFloat(getComputedStyle(strip).top) + 0.5,
			);
		update();
		window.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update);
		pinnable.addEventListener("change", update);
		return () => {
			window.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
			pinnable.removeEventListener("change", update);
		};
	}, []);

	return (
		<div
			ref={stripRef}
			id={id}
			// Shrinking gives the room it frees back as a bottom margin, easing
			// in step with the panel's height, so the strip takes the same
			// space in the page throughout: nothing under the reader's finger
			// moves, and the strip can't unpin itself by getting shorter. The
			// margin is the two panel heights' difference, each floored at
			// the panel's `min-h-40`.
			className={`top-(--head) z-10 -mx-3 -mt-3 border-hairline border-b bg-base-100 px-3 pt-3 pb-3 max-lg:transition-[margin-bottom] max-lg:duration-200 motion-reduce:transition-none max-lg:[@media(min-height:32rem)]:sticky sm:-mx-4 sm:px-4 lg:sticky lg:top-20 lg:mx-0 lg:mt-0 lg:border-0 lg:bg-transparent lg:p-0 ${shrunk ? "max-lg:mb-[calc(max(33svh,10rem)_-_max(25svh,10rem))]" : ""}`}
		>
			<ReviewPreview
				previewUrl={previewUrl}
				filename={filename}
				pinned={shrunk ? "shrunk" : "rest"}
			/>
		</div>
	);
}
