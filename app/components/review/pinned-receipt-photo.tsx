import { ReviewPreview } from "~/components/review/review-preview";

interface PinnedReceiptPhotoProps {
	previewUrl: string | null;
	filename: string;
	/** For a page that scrolls back to the photo (see `scrollToPhoto`). */
	id?: string;
}

/**
 * For the fields column beside a `PinnedReceiptPhoto`: while the photo is
 * pinned, a focused field (a tap, or Tab) scrolls clear of the strip rather
 * than under it. The strip is the panel's 25svh (never under its `min-h-40`)
 * plus its controls row, insets and hairline (about 5rem), plus room for the
 * field's own label above it. The save bar is left out: it is pinned to the
 * bottom, so its buttons never need to clear the top. Nothing when there is no
 * photo to pin.
 */
export function belowPinnedPhoto(previewUrl: string | null): string {
	return previewUrl
		? "max-lg:[@media(min-height:32rem)]:[&_:is(input,select,textarea,button):not([data-save-bar]_*)]:scroll-mt-[calc(max(25svh,10rem)+7.5rem)]"
		: "";
}

/**
 * The receipt photo on the two editors, kept in view while the fields scroll
 * so a price can be checked against the paper without scrolling back up.
 *
 * Beside the fields from `lg`, it sticks just below the top. Under `lg` it sits
 * above them, so it pins to the screen's top edge at a quarter of its height
 * (`ReviewPreview`'s `pinned`) on a solid strip that bleeds out to the page's
 * own inset (`px-3`, `sm:px-4` in the app layout), with a hairline underneath —
 * the fields pass cleanly beneath it instead of showing through the gaps
 * around the rounded panel. `-mt-3 pt-3` gives the panel the same breathing
 * room from the screen's edge when pinned without moving it at rest.
 *
 * Not on a screen under 32rem tall (a phone on its side), where the strip
 * would leave the fields almost no room — there the photo scrolls with the
 * page, as before. The same `min-height:32rem` gates `belowPinnedPhoto`;
 * change one, change both (Tailwind can't read it from a shared variable).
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
			<div id={id} className="lg:sticky lg:top-4">
				<ReviewPreview previewUrl={previewUrl} filename={filename} />
			</div>
		);
	}
	return (
		<div
			id={id}
			className="top-0 z-10 -mx-3 -mt-3 border-hairline border-b bg-base-100 px-3 pt-3 pb-3 max-lg:[@media(min-height:32rem)]:sticky sm:-mx-4 sm:px-4 lg:sticky lg:top-4 lg:mx-0 lg:mt-0 lg:border-0 lg:bg-transparent lg:p-0"
		>
			<ReviewPreview previewUrl={previewUrl} filename={filename} pinned />
		</div>
	);
}
