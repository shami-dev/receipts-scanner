import { keepPhotoSplit, readPhotoSplit } from "~/lib/photo-split";

/**
 * The border between the photo and the items on a phone. Dragged, it gives the
 * photo one height that stays, in place of starting tall and shrinking to a
 * strip. A double tap goes back to that.
 *
 * While someone types on a touch screen, a tall photo steps aside for the
 * keyboard (`data-typing`), which covers what the page believes is in view.
 *
 * It sets `--split` and `data-split` on what the photo and the items are in;
 * the limits are in `styles/review.css`.
 */
export interface SplitParts {
	/** What the photo, the border and the items are in. */
	bench: HTMLElement;
	frame: HTMLElement;
	handle: HTMLElement;
	rows: HTMLElement;
}

export interface PhotoSplit {
	isDragging: () => boolean;
	/** Says where the border is, to who can't see it. */
	describe: () => void;
}

/** A finger that moved less than this tapped. */
const DRAG_FROM = 8;
const DOUBLE_TAP_MS = 350;
/** One press of an arrow key. */
const STEP = 24;
/** A tap that ends the typing has to land before the page moves under it. */
const AFTER_TYPING_MS = 300;

export function splitPhoto(
	{ bench, frame, handle, rows }: SplitParts,
	{ signal, onChange }: { signal: AbortSignal; onChange: () => void },
): PhotoSplit {
	let grab: {
		pointer: number;
		startY: number;
		/** From the finger up to the photo's lower edge. */
		offset: number;
		isDragging: boolean;
	} | null = null;
	let tappedAt = Number.NEGATIVE_INFINITY;

	const isSplit = () => bench.dataset.split !== undefined;
	const edge = () => frame.getBoundingClientRect().bottom;
	const visibleTop = () => Math.max(0, frame.getBoundingClientRect().top);

	const put = (height: number) => {
		bench.style.setProperty("--split", `${height}px`);
		bench.dataset.split = "";
	};

	/** Takes over at the height the photo has now, with nothing moving. */
	function take() {
		if (isSplit()) return;
		const before = rows.getBoundingClientRect().top;
		put(edge() - visibleTop());
		const after = rows.getBoundingClientRect().top;
		window.scrollBy({ top: after - before, behavior: "instant" });
	}

	function resize(height: number) {
		delete bench.dataset.typing;
		take();
		put(height);
		onChange();
		describe();
	}

	/** Back to the photo that shrinks by itself, at the same item. */
	function reset() {
		if (!isSplit()) return;
		const passed =
			handle.getBoundingClientRect().bottom - rows.getBoundingClientRect().top;
		delete bench.dataset.split;
		bench.style.removeProperty("--split");
		if (passed > 1) {
			const strip =
				frame.offsetHeight + Number.parseFloat(getComputedStyle(frame).top);
			const wanted = strip + handle.offsetHeight - passed;
			window.scrollBy({
				top: rows.getBoundingClientRect().top - wanted,
				behavior: "instant",
			});
		}
		keepPhotoSplit(null);
		onChange();
		describe();
	}

	/** What fits is kept, and not how far past it the finger went. A photo too
	 * short for the height chosen before says nothing about the next one. */
	function keep() {
		const height = frame.offsetHeight;
		const photo = Number.parseFloat(
			bench.style.getPropertyValue("--photo-height"),
		);
		if (height >= photo - 1 && (readPhotoSplit() ?? 0) > height) return;
		keepPhotoSplit(height);
	}

	function describe() {
		const share = (edge() - visibleTop()) / window.innerHeight;
		const percent = Math.max(0, Math.min(100, Math.round(share * 100)));
		handle.setAttribute("aria-valuenow", String(percent));
	}

	const onDown = (event: PointerEvent) => {
		if (event.button !== 0 || !event.isPrimary) return;
		handle.setPointerCapture(event.pointerId);
		grab = {
			pointer: event.pointerId,
			startY: event.clientY,
			offset: event.clientY - edge(),
			isDragging: false,
		};
	};
	const onMove = (event: PointerEvent) => {
		if (!grab || grab.pointer !== event.pointerId) return;
		if (!grab.isDragging) {
			if (Math.abs(event.clientY - grab.startY) < DRAG_FROM) return;
			grab.isDragging = true;
			handle.dataset.held = "";
		}
		resize(event.clientY - grab.offset - visibleTop());
	};
	const onUp = (event: PointerEvent) => {
		if (!grab || grab.pointer !== event.pointerId) return;
		const { isDragging } = grab;
		grab = null;
		delete handle.dataset.held;
		if (isDragging) {
			tappedAt = Number.NEGATIVE_INFINITY;
			keep();
			return;
		}
		if (event.type === "pointercancel") return;
		// By hand, as a phone's browser doesn't always send a double click.
		const isSecond = event.timeStamp - tappedAt < DOUBLE_TAP_MS;
		tappedAt = isSecond ? Number.NEGATIVE_INFINITY : event.timeStamp;
		if (isSecond) reset();
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key === "Enter") reset();
		else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			const step = event.key === "ArrowDown" ? STEP : -STEP;
			resize(edge() - visibleTop() + step);
			keep();
		} else return;
		event.preventDefault();
	};

	let typed = 0;
	const onFocus = ({ target }: FocusEvent) => {
		const isField =
			target instanceof Element && target.matches("input, textarea");
		if (!isField || !matchMedia("(pointer: coarse)").matches) return;
		window.clearTimeout(typed);
		bench.dataset.typing = "";
	};
	const onBlur = () => {
		window.clearTimeout(typed);
		typed = window.setTimeout(() => {
			delete bench.dataset.typing;
		}, AFTER_TYPING_MS);
	};
	rows.addEventListener("focusin", onFocus, { signal });
	rows.addEventListener("focusout", onBlur, { signal });
	signal.addEventListener("abort", () => window.clearTimeout(typed));

	handle.addEventListener("pointerdown", onDown, { signal });
	handle.addEventListener("pointermove", onMove, { signal });
	handle.addEventListener("pointerup", onUp, { signal });
	handle.addEventListener("pointercancel", onUp, { signal });
	handle.addEventListener("keydown", onKey, { signal });

	const kept = readPhotoSplit();
	if (kept !== null) put(kept);

	return { isDragging: () => grab?.isDragging === true, describe };
}
