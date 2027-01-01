import { splitPhoto } from "~/components/review/photo-split";
import { findRows, type PaperBounds } from "~/lib/paper-bounds";
import {
	afterDrag,
	clamp,
	downTo,
	fitsPaper,
	followAbove,
	followBeside,
	heightOfLines,
	linesAtPrices,
	type Paper,
	type PrintedLines,
	printHabitOf,
	type Shift,
	type Stop,
} from "~/lib/photo-follow";
import { readPhoto } from "~/lib/read-paper-bounds";

/**
 * Moves the photo of a receipt along with the items, straight on the page: this
 * runs on every frame of a scroll, where React has no business. The sums are in
 * `lib/photo-follow.ts`, the look in `styles/review.css`.
 *
 * It reads the rows by `data-line`: `head`, an item's id, or `total`. What it
 * leaves on the page is `data-now` on the row being read, `data-on` on the
 * light, and the photo's place and size.
 *
 * Where the place of an item isn't known well enough, and once someone moved or
 * pinched the photo themselves, it stays as they have it.
 */

export interface FollowerParts {
	/** The frame the photo is seen through. */
	frame: HTMLElement;
	/** Photo and light together, as one long strip of film behind it. */
	film: HTMLElement;
	image: HTMLImageElement;
	/** Leaves the lines being read bright and dims the rest. */
	light: HTMLElement;
	/** The button for the whole receipt, which stays in the frame's corner. */
	corner: HTMLElement;
	/** The border under the photo, which makes it taller or shorter. */
	handle: HTMLElement;
	/** What the rows are in. */
	rows: HTMLElement;
	/** What all of them are in. */
	bench: HTMLElement;
}

export interface FollowerSettings {
	chainKey: string;
	lines: PrintedLines;
	paper: PaperBounds | null;
	/** Where its print is, when its edges couldn't be found. */
	print: PaperBounds | null;
	/** The row that is open, by its `data-line`. */
	openRow: string | null;
	onTap: () => void;
}

export interface PhotoFollower {
	update: (settings: Partial<FollowerSettings>) => void;
	/** Scrolls a row under the photo, unless it is in full view already. */
	reach: (line: string, how?: { isInstant?: boolean }) => void;
	stop: () => void;
}

/** The paper, as a share of the frame's width, and the table around it. */
const PAPER_WIDTH = 0.94;
const TABLE = 0.05;
/** Beside the items: the least a photo is shrunk so that all of it shows. */
const LEAST_SCALE = 0.72;
/** What the page needs beside a photo as tall as the window. */
const AROUND_FRAME = 176;
/** The bars above and below the paper, on a phone. */
const BARS = 130;
/** A toolbar that comes or goes changes the window by less than this. */
const TOOLBAR = 120;
/** A finger that moved less than this tapped. */
const DRAG_FROM = 6;
/** Lines of the photo above where the first item is guessed to be. */
const LINES_ABOVE = 5;
/** How far a pinch goes in. */
const MOST_ZOOM = 4;
/** A pinch that ends this close to fitting the frame is put back to that. */
const SNAPS_FROM = 1.08;
/** The long side of the copy that prices are looked for on. */
const PRICE_SCAN = 1600;
/** A release can fire a click that belongs to the drag. */
const NO_TAP_AFTER_DRAG_MS = 400;

const middleOf = ({ top, height }: DOMRect): number => top + height / 2;

export function followPhoto(
	parts: FollowerParts,
	initial: FollowerSettings,
): PhotoFollower {
	const { frame, film, image, light, corner, handle, rows, bench } = parts;
	let settings = initial;
	/** What is known of the store, and that as corrected on this photo. */
	let measured = printHabitOf(settings.chainKey);
	let habit = measured;
	/** The lines of the items as they were found on the photo. */
	let found: PrintedLines | null = null;

	/** The receipt on the film, and what it was measured for. */
	let paper: Paper | null = null;
	/** The items can be found on it. */
	let isSure = false;
	let measuredFor = "";
	let screenHeight = 0;

	let shift: Shift | null = null;
	/** Where the film is, which a drag moves away from `shift`. */
	let filmTop = 0;
	/** What the film was put in place by, to glide when that changes. */
	let mode = "";

	/** The row the page scrolled to by itself, until someone scrolls. */
	let held: string | null = null;
	/** The row the mouse or the keyboard is at. */
	let pointed: string | null = null;
	/** The photo was moved by hand: for a `glance` before the items, until the
	 * page scrolls, or to be `kept` there. */
	let hand: "glance" | "kept" | null = null;
	/** How much larger than it fits the frame, and how far to the side. Null
	 * until it is pinched. */
	let pinched: { zoom: number; aside: number } | null = null;
	let tick = 0;

	const isBeside = () =>
		getComputedStyle(frame).getPropertyValue("--beside").trim() === "1";
	const stickyTop = () => Number.parseFloat(getComputedStyle(frame).top) || 0;
	const rowOf = (line: string) =>
		rows.querySelector<HTMLElement>(`[data-line="${CSS.escape(line)}"]`);

	const lines = () => found ?? settings.lines;
	const lineOf = (line: string): number | undefined =>
		line === "total" ? lines().total : lines().items.get(Number(line));

	/* ---------- Measuring ---------- */

	/** Sizes the photo so that the paper on it is as wide as the frame. */
	function develop(beside: boolean): Paper {
		const { left, right, top, bottom } = settings.paper ??
			settings.print ?? {
				left: 0,
				right: 1,
				top: 0,
				bottom: 1,
			};
		const frameWidth = frame.clientWidth;
		const isFound = settings.paper !== null;
		const lay = (scale: number) => {
			// Never so small that the photo itself is narrower than the frame.
			const share = Math.max(PAPER_WIDTH, right - left);
			const paperWidth = frameWidth * share * scale;
			const width = paperWidth / (right - left);
			const height = (width * image.naturalHeight) / image.naturalWidth;
			const table = isFound ? TABLE * frameWidth * scale : 0;
			// Pinched, all of the photo can be looked at, whatever was found on it.
			const from = pinched ? 0 : Math.max(0, top * height - table);
			const to = pinched ? height : Math.min(height, bottom * height + table);
			return { paperWidth, width, height, from, tall: to - from };
		};
		const whole = lay(1);
		const fit = beside
			? clamp((window.innerHeight - AROUND_FRAME) / whole.tall, LEAST_SCALE, 1)
			: 1;
		const photo = lay(fit * (pinched?.zoom ?? 1));
		const { width, height, from, tall, paperWidth } = photo;
		image.style.width = `${width}px`;
		image.style.height = `${height}px`;
		const middle = frameWidth / 2 - ((left + right) / 2) * width;
		if (pinched) {
			// No further to the side than the photo goes.
			const room = frameWidth - width;
			const at = room < 0 ? clamp(middle + pinched.aside, room, 0) : room / 2;
			pinched.aside = at - middle;
			image.style.left = `${at}px`;
		} else image.style.left = `${middle}px`;
		image.style.top = `${-from}px`;
		film.style.height = `${tall}px`;
		const at = { top: top * height - from, width: paperWidth };
		isSure =
			found !== null ||
			(isFound &&
				measured.isKnown &&
				fitsPaper(
					settings.lines,
					{ ...at, bottom: bottom * height - from },
					habit,
				));
		return at;
	}

	/**
	 * How tall the frame is above the items: as tall as there is room for when
	 * the photo, the items and the buttons fit on one screen, and never taller
	 * than its lines (`.shot` has the rest).
	 */
	function sizeFrame(at: Paper, beside: boolean) {
		const { style } = frame;
		const tall = film.offsetHeight;
		// The border needs it too.
		bench.style.setProperty("--photo-height", `${tall}px`);
		style.removeProperty("--full");
		if (beside) return;
		const faces = rows.querySelectorAll("[data-face]");
		const lastFace = faces[faces.length - 1]?.getBoundingClientRect().bottom;
		const itemsHeight = (lastFace ?? 0) - rows.getBoundingClientRect().top;
		const room = window.innerHeight - BARS - handle.offsetHeight - itemsHeight;
		const needed = heightOfLines(lines(), at, habit);
		if (room >= needed)
			style.setProperty("--full", `${Math.min(tall, room)}px`);
		else style.setProperty("--lines", `${Math.min(tall, needed)}px`);
	}

	function measure(beside: boolean): Paper {
		const wanted = [
			image.src,
			frame.clientWidth,
			settings.paper?.left,
			settings.print?.left,
			beside,
		].join();
		const isSamePhoto = wanted === measuredFor;
		const isSameScreen = Math.abs(window.innerHeight - screenHeight) <= TOOLBAR;
		if (paper && isSamePhoto && (isSameScreen || pinched)) return paper;
		measuredFor = wanted;
		screenHeight = window.innerHeight;
		if (!isSamePhoto) {
			// Where it was moved to means nothing at another size.
			pinched = null;
			hand = null;
			found = findLines();
		}
		paper = develop(beside);
		sizeFrame(paper, beside);
		mode = "";
		return paper;
	}

	/** Looks for the prices on the photo, at a store where that is needed. */
	function findLines(): PrintedLines | null {
		const { paper: bounds, lines: printed } = settings;
		const { prices } = measured;
		if (!bounds || !prices) return null;
		const rows = readPhoto(image, {
			find: (gray, width, height) =>
				findRows(gray, width, height, { paper: bounds, ...prices }),
			size: PRICE_SCAN,
		});
		return rows && linesAtPrices(printed, rows, measured);
	}

	/* ---------- Following ---------- */

	function follow() {
		if (grab?.isDragging || pinch || image.naturalWidth === 0) return;
		const beside = isBeside();
		const at = measure(beside);
		const sticky = stickyTop();
		/** What is left of the photo over the items, and how much of it is gone. */
		const strip = beside ? 0 : frame.offsetHeight + sticky;
		const hidden = beside
			? 0
			: clamp(-frame.getBoundingClientRect().top, 0, -sticky);
		corner.style.transform = `translateY(${hidden}px)`;
		if (hand && shift) {
			// It stays where it was put, as far as a frame of another height allows.
			const least = Math.min(hidden, frame.offsetHeight - film.offsetHeight);
			moveFilm(clamp(filmTop + hidden - shift.most, least, hidden));
			shift = { ...shift, least, most: hidden };
			return;
		}
		if (!isSure) {
			rest(at, { hidden, beside });
			return;
		}

		const line = habit.pitch * at.width;
		const down = (place: number) => downTo(place, at, habit);
		const stops = [
			...rows.querySelectorAll<HTMLElement>("[data-line]"),
		].flatMap((row): Stop[] => {
			const key = row.dataset.line ?? "";
			const place = lineOf(key);
			if (place === undefined) return [];
			const face = row.querySelector("[data-face]") ?? row;
			return [
				{
					key,
					middle: middleOf(face.getBoundingClientRect()),
					bottom: row.getBoundingClientRect().bottom,
					down: down(place),
				},
			];
		});
		if (stops.length === 0) return;

		const { scrollHeight, clientHeight } = document.documentElement;
		const scrolled = window.scrollY;
		const page = {
			photo: film.offsetHeight,
			frame: frame.offsetHeight,
			stops,
			scrolled,
			toGo: Math.max(0, scrollHeight - clientHeight - scrolled),
		};
		/** Where a row is on the photo. One added by hand isn't on it. */
		const placeOf = (key: string) => ({
			key,
			down:
				key === "head"
					? at.top + strip * 0.4
					: down(lineOf(key) ?? lines().total),
		});

		let next: Shift;
		if (beside) {
			const key = held ?? settings.openRow ?? pointed;
			const isOnPhoto = key === "head" || (key && lineOf(key) !== undefined);
			next = followBeside({
				...page,
				screen: window.innerHeight,
				at: key && isOnPhoto ? placeOf(key) : null,
			});
		} else {
			const covered = strip + handle.offsetHeight;
			const key = held ?? settings.openRow;
			next = followAbove({
				...page,
				strip: covered,
				hidden,
				open: key && isInView(key, covered) ? placeOf(key) : null,
				line,
			});
		}

		const nextMode = beside ? `beside ${next.now}` : `above ${held ?? ""}`;
		moveFilm(next.top, {
			glides: shift !== null && mode !== "" && nextMode !== mode,
		});
		mode = nextMode;
		shift = next;

		light.style.setProperty("--line", `${line}px`);
		light.style.transform = `translateY(${next.down}px)`;
		const isReading =
			next.now !== null &&
			next.now !== "head" &&
			(beside || hidden > 20 || sticky === 0);
		const overflows = page.photo > page.frame;
		light.toggleAttribute(
			"data-on",
			isReading && (beside ? next.now !== "" && overflows : true),
		);
		for (const row of rows.querySelectorAll<HTMLElement>("[data-line]")) {
			row.toggleAttribute("data-now", row.dataset.line === next.now);
		}
		if (!beside) split.describe();
	}

	/** Opens the photo near the items, and leaves it there. */
	function rest(
		at: Paper,
		{ hidden, beside }: { hidden: number; beside: boolean },
	) {
		const least = Math.min(hidden, frame.offsetHeight - film.offsetHeight);
		// The guess starts well above the items, not to cut the first ones off.
		const from =
			beside || !(settings.paper ?? settings.print)
				? 0
				: downTo(-LINES_ABOVE, at, habit);
		const top = clamp(hidden - Math.max(0, from), least, hidden);
		moveFilm(top);
		shift = { top, down: 0, now: null, least, most: hidden };
		unmark();
		if (!beside) split.describe();
	}

	/** Nothing is being read, as far as the photo knows. */
	function unmark() {
		light.toggleAttribute("data-on", false);
		for (const row of rows.querySelectorAll("[data-now]"))
			row.removeAttribute("data-now");
	}

	/** Whether an open row still has something between the strip and the bar. */
	function isInView(line: string, strip: number): boolean {
		const row = rowOf(line);
		if (!row) return false;
		const { top, bottom } = row.getBoundingClientRect();
		return bottom > strip + 20 && top < saveBarTop() - 40;
	}

	const saveBarTop = () =>
		document.querySelector("[data-save-bar]")?.getBoundingClientRect().top ??
		window.innerHeight;

	function moveFilm(top: number, { glides = false } = {}) {
		if (glides) {
			film.dataset.glides = "";
			window.setTimeout(() => delete film.dataset.glides, 300);
		}
		filmTop = top;
		film.style.transform = `translateY(${top.toFixed(1)}px)`;
	}

	function soon() {
		if (tick) return;
		tick = requestAnimationFrame(() => {
			tick = 0;
			follow();
		});
	}

	/* ---------- The page moves ---------- */

	const onScroll = () => {
		if (grab || pinch) return;
		if (hand === "glance" && !split.isDragging()) {
			hand = null;
			mode = "looked";
		}
		soon();
	};
	const letGoOfRow = () => {
		if (!grab && !split.isDragging()) held = null;
	};
	/** The mouse or the keyboard is at a row, which the photo beside it follows. */
	const pointAt = (event: PointerEvent | FocusEvent) => {
		if ("pointerType" in event && event.pointerType === "touch") return;
		const row =
			event.target instanceof Element
				? event.target.closest<HTMLElement>("[data-line]")
				: null;
		pointed = row?.dataset.line ?? null;
		soon();
	};
	/** Not when only the page moved, under a mouse that lies still. */
	const onMouse = (event: PointerEvent) => {
		if (held === null || event.pointerType === "touch") return;
		if (event.movementX === 0 && event.movementY === 0) return;
		held = null;
		soon();
	};

	function reach(line: string, { isInstant = false } = {}) {
		const row = rowOf(line);
		if (!row) return;
		held = line;
		if (hand === "glance") hand = null;
		const beside = isBeside();
		const { top, bottom } = row.getBoundingClientRect();
		const strip = beside
			? stickyTop()
			: frame.offsetHeight + stickyTop() + handle.offsetHeight;
		const covered = beside
			? strip
			: Math.max(strip, handle.getBoundingClientRect().bottom);
		if (top >= covered && bottom <= saveBarTop()) {
			soon();
			return;
		}
		const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
		window.scrollTo({
			top: window.scrollY + top - strip - (beside ? 60 : 10),
			behavior: isInstant || isCalm ? "instant" : "smooth",
		});
		soon();
	}

	/* ---------- The photo is dragged ---------- */

	interface Point {
		x: number;
		y: number;
	}
	let grab: {
		pointer: number;
		start: Point;
		last: Point;
		from: number;
		isDragging: boolean;
	} | null = null;
	let droppedAt = 0;
	/** The fingers on the photo. */
	const fingers = new Map<number, Point>();
	let pinch: { apart: number; zoom: number; middle: Point } | null = null;

	const pointOf = (event: PointerEvent): Point => ({
		x: event.clientX,
		y: event.clientY,
	});
	const grabAt = (pointer: number, start: Point, isDragging = false) => {
		grab = { pointer, start, last: start, from: filmTop, isDragging };
	};

	const onDown = (event: PointerEvent) => {
		const isOnButton =
			event.target instanceof Element && event.target.closest("button, a");
		if (event.button !== 0 || isOnButton || !shift) return;
		if (event.isPrimary) fingers.clear();
		fingers.set(event.pointerId, pointOf(event));
		if (fingers.size === 1) grabAt(event.pointerId, pointOf(event));
		else if (fingers.size === 2) startPinch();
	};
	const onMove = (event: PointerEvent) => {
		if (!fingers.has(event.pointerId)) return;
		// Let go outside the photo, which then wasn't told.
		if (event.pointerType === "mouse" && event.buttons === 0) {
			onUp(event);
			return;
		}
		fingers.set(event.pointerId, pointOf(event));
		if (pinch) movePinch(pinch);
		else drag(event);
	};
	function drag(event: PointerEvent) {
		if (!grab || !shift || grab.pointer !== event.pointerId) return;
		const moved = event.clientY - grab.start.y;
		if (!grab.isDragging) {
			const aside = pinched ? event.clientX - grab.start.x : 0;
			if (Math.hypot(moved, aside) < DRAG_FROM) return;
			grab.isDragging = true;
			if (Math.abs(moved) >= DRAG_FROM)
				grab.start.y += Math.sign(moved) * DRAG_FROM;
			grab.last = pointOf(event);
			frame.setPointerCapture(event.pointerId);
			delete film.dataset.glides;
		}
		if (pinched) {
			pinched.aside += event.clientX - grab.last.x;
			paper = develop(isBeside());
		}
		const wanted = grab.from + event.clientY - grab.start.y;
		const { least, most } = shift;
		const top = least < most ? clamp(wanted, least, most) : shift.top;
		moveFilm(top);
		// The photo is at its end, so the finger moves the page from here.
		if (top !== wanted && event.pointerType !== "mouse") {
			window.scrollBy(0, grab.last.y - event.clientY);
			grab.start.y += wanted - top;
		}
		grab.last = pointOf(event);
	}
	const onUp = (event: PointerEvent) => {
		if (!fingers.delete(event.pointerId)) return;
		if (pinch) {
			droppedAt = event.timeStamp;
			if (fingers.size < 2) endPinch();
			else startPinch();
			return;
		}
		if (!grab || grab.pointer !== event.pointerId) return;
		const { isDragging } = grab;
		grab = null;
		if (!isDragging || !shift || !paper) return;
		droppedAt = event.timeStamp;
		settle(filmTop - shift.top, shift, paper);
	};

	function settle(by: number, from: Shift, at: Paper) {
		if (hand === "kept" || !isSure) {
			hand = "kept";
			shift = { ...from, top: filmTop };
			soon();
			return;
		}
		const result = afterDrag(by, from, at, habit);
		if (result === "look") {
			// Off by that much while the items pass, it has the wrong place for them.
			hand = from.now === null ? "glance" : "kept";
			if (hand === "kept") unmark();
			return;
		}
		if (result) habit = result;
		follow();
	}

	/* ---------- The photo is pinched ---------- */

	const measurePinch = () => {
		const [a, b] = [...fingers.values()];
		return {
			apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
			middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
		};
	};

	function startPinch() {
		grab = null;
		held = null;
		hand = "kept";
		unmark();
		delete film.dataset.glides;
		for (const pointer of fingers.keys()) frame.setPointerCapture(pointer);
		pinch = { ...measurePinch(), zoom: pinched?.zoom ?? 1 };
	}

	function movePinch(from: NonNullable<typeof pinch>) {
		const { apart, middle } = measurePinch();
		zoomTo((from.zoom * apart) / from.apart, from.middle, middle);
		from.middle = middle;
	}

	function endPinch() {
		pinch = null;
		const zoom = pinched?.zoom ?? 1;
		if (pinched && zoom < SNAPS_FROM && zoom > 1 / SNAPS_FROM) {
			const { left, width, top, height } = frame.getBoundingClientRect();
			const middle = { x: left + width / 2, y: top + height / 2 };
			pinched.aside = 0;
			zoomTo(1, middle, { ...middle });
			pinched.aside = 0;
			paper = develop(isBeside());
		}
		// The finger that is left goes on moving it.
		const [rest] = fingers;
		if (rest) grabAt(rest[0], { ...rest[1] }, true);
		soon();
	}

	/** Out as far as the whole width of the photo. */
	function leastZoom(): number {
		const { left, right } = settings.paper ??
			settings.print ?? { left: 0, right: 1 };
		return Math.min(1, (right - left) / PAPER_WIDTH);
	}

	/** Makes the photo larger or smaller, with what was at `from` now at `to`. */
	function zoomTo(wanted: number, from: Point, to: Point) {
		if (!shift) return;
		const was = image.getBoundingClientRect();
		const beside = isBeside();
		pinched = {
			zoom: clamp(wanted, leastZoom(), MOST_ZOOM),
			aside: pinched?.aside ?? 0,
		};
		paper = develop(beside);
		const now = image.getBoundingClientRect();
		pinched.aside +=
			to.x - ((from.x - was.left) / was.width) * now.width - now.left;
		paper = develop(beside);
		const top =
			to.y -
			((from.y - was.top) / was.height) * now.height -
			frame.getBoundingClientRect().top;
		const least = Math.min(shift.most, frame.offsetHeight - film.offsetHeight);
		moveFilm(clamp(top, least, shift.most));
		shift = { ...shift, top: filmTop, least };
	}

	const onClick = (event: MouseEvent) => {
		const isOnButton =
			event.target instanceof Element && event.target.closest("button, a");
		if (isOnButton || event.timeStamp - droppedAt < NO_TAP_AFTER_DRAG_MS)
			return;
		settings.onTap();
	};

	/* ---------- Listening ---------- */

	const listening = new AbortController();
	const { signal } = listening;
	const passive = { passive: true, signal };
	const split = splitPhoto(
		{ bench, frame, handle, rows },
		{ signal, onChange: follow },
	);
	window.addEventListener("scroll", onScroll, passive);
	window.addEventListener("resize", soon, passive);
	window.addEventListener("wheel", letGoOfRow, passive);
	window.addEventListener("touchmove", letGoOfRow, passive);
	image.addEventListener("load", soon, { signal });
	rows.addEventListener("pointerover", pointAt, { signal });
	rows.addEventListener("pointermove", onMouse, { signal });
	rows.addEventListener("focusin", pointAt, { signal });
	// Two fingers on the photo zoom the photo and not the page, also in a browser
	// that doesn't go by `touch-action`.
	frame.addEventListener(
		"touchmove",
		(event) => {
			if (event.touches.length > 1 && event.cancelable) event.preventDefault();
		},
		{ passive: false, signal },
	);
	frame.addEventListener("pointerdown", onDown, { signal });
	frame.addEventListener("pointermove", onMove, { signal });
	frame.addEventListener("pointerup", onUp, { signal });
	frame.addEventListener("pointercancel", onUp, { signal });
	frame.addEventListener("click", onClick, { signal });
	const observer = new ResizeObserver(soon);
	observer.observe(frame);
	observer.observe(rows);
	soon();

	return {
		update: (next) => {
			settings = { ...settings, ...next };
			const known = printHabitOf(settings.chainKey);
			if (known !== measured) {
				measured = known;
				habit = known;
				measuredFor = "";
			}
			soon();
		},
		reach,
		stop: () => {
			listening.abort();
			observer.disconnect();
			cancelAnimationFrame(tick);
		},
	};
}
