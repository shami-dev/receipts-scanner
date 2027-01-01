/**
 * How tall someone wants the photo over the items, as they dragged it on this
 * device. In pixels, as a hand judges it; the page keeps it within what fits
 * the screen (`--split` in `styles/review.css`). Null until they did: then the
 * photo starts tall and shrinks by itself.
 */
const KEY = "photo-split";

export function readPhotoSplit(): number | null {
	try {
		const kept = Number(localStorage.getItem(KEY));
		return Number.isFinite(kept) && kept > 0 ? kept : null;
	} catch {
		// Storage is switched off.
		return null;
	}
}

export function keepPhotoSplit(height: number | null): void {
	try {
		if (height === null) localStorage.removeItem(KEY);
		else localStorage.setItem(KEY, String(Math.round(height)));
	} catch {
		// Full or switched off. It holds until the page is left.
	}
}
