import { splitPhoto } from "~/components/review/photo-split";
import type { PaperBounds } from "~/lib/paper-bounds";
import {
	afterDrag,
	clamp,
	downTo,
	followAbove,
	followBeside,
	heightOfLines,
	type Paper,
	type PrintedLines,
	type PrintHabit,
	type Shift,
	type Stop,
} from "~/lib/photo-follow";
import { keepPrintHabit, readPrintHabit } from "~/lib/print-habits";

/**
 * Moves the photo of a receipt along with the items, straight on the page: this
 * runs on every frame of a scroll, where React has no business. The sums are in
 * `lib/photo-follow.ts`, the look in `styles/review.css`.
 *
 * It reads the rows by `data-line`: `head`, an item's id, or `total`. What it
 * leaves on the page is `data-now` on the row being read, `data-on` on the
 * light and on the hint, and the photo's place.
 */

export interface FollowerParts {
	/** The frame the photo is seen through. */
	frame: HTMLElement;
	/** Photo and light together, as one long strip of film behind it. */
	film: HTMLElement;
	image: HTMLImageElement;
	/** Leaves the lines being read bright and dims the rest. */
	light: HTMLElement;
	hint: HTMLElement;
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
	/** The row that is open, by its `data-line`. */
	openRow: string | null;
	/** The photo of a store seen for the first time was dragged into place. */
	onLinedUp: () => void;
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
/** A release can fire a click that belongs to the drag. */
const NO_TAP_AFTER_DRAG_MS = 400;

const middleOf = ({ top, height }: DOMRect): number => top + height / 2;

export function followPhoto(
	parts: FollowerParts,
	initial: FollowerSettings,
): PhotoFollower {
	const { frame, film, image, light, hint, corner, handle, rows, bench } =
		parts;
	let settings = initial;
	let habit = readPrintHabit(settings.chainKey);

	/** The receipt on the film, and what it was measured for. */
	let paper: Paper | null = null;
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
	/** The photo was dragged for a look around, and stays there for now. */
	let isLooking = false;
	let tick = 0;

	const isBeside = () =>
		getComputedStyle(frame).getPropertyValue("--beside").trim() === "1";
	const stickyTop = () => Number.parseFloat(getComputedStyle(frame).top) || 0;
	const rowOf = (line: string) =>
		rows.querySelector<HTMLElement>(`[data-line="${CSS.escape(line)}"]`);

	const lineOf = (line: string): number | undefined =>
		line === "total"
			? settings.lines.total
			: settings.lines.items.get(Number(line));

	/* ---------- Measuring ---------- */

	/** Sizes the photo so that the paper on it is as wide as the frame. */
	function develop(beside: boolean): Paper {
		const { left, right, top, bottom } = settings.paper ?? {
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
			const from = Math.max(0, top * height - table);
			const to = Math.min(height, bottom * height + table);
			return { paperWidth, width, height, from, tall: to - from };
		};
		const whole = lay(1);
		const photo = beside
			? lay(
					clamp(
						(window.innerHeight - AROUND_FRAME) / whole.tall,
						LEAST_SCALE,
						1,
					),
				)
			: whole;
		const { width, height, from, tall, paperWidth } = photo;
		image.style.width = `${width}px`;
		image.style.height = `${height}px`;
		image.style.left = `${frameWidth / 2 - ((left + right) / 2) * width}px`;
		image.style.top = `${-from}px`;
		film.style.height = `${tall}px`;
		return { top: top * height - from, width: paperWidth };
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
		const lines = heightOfLines(settings.lines, at, habit);
		if (room >= lines) style.setProperty("--full", `${Math.min(tall, room)}px`);
		else style.setProperty("--lines", `${Math.min(tall, lines)}px`);
	}

	function measure(beside: boolean): Paper {
		const wanted = [
			settings.chainKey,
			image.src,
			frame.clientWidth,
			settings.paper?.left,
			beside,
		].join();
		const isSameScreen = Math.abs(window.innerHeight - screenHeight) <= TOOLBAR;
		if (paper && wanted === measuredFor && isSameScreen) return paper;
		measuredFor = wanted;
		screenHeight = window.innerHeight;
		paper = develop(beside);
		sizeFrame(paper, beside);
		mode = "";
		return paper;
	}

	/* ---------- Following ---------- */

	function follow() {
		if (grab?.isDragging || image.naturalWidth === 0) return;
		const beside = isBeside();
		const at = measure(beside);
		const sticky = stickyTop();
		/** What is left of the photo over the items, and how much of it is gone. */
		const strip = beside ? 0 : frame.offsetHeight + sticky;
		const hidden = beside
			? 0
			: clamp(-frame.getBoundingClientRect().top, 0, -sticky);
		corner.style.transform = `translateY(${hidden}px)`;
		if (isLooking && shift) {
			// It stays where it was put, as far as a frame of another height allows.
			const least = Math.min(hidden, frame.offsetHeight - film.offsetHeight);
			moveFilm(clamp(filmTop + hidden - shift.most, least, hidden));
			shift = { ...shift, least, most: hidden };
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
					: down(lineOf(key) ?? settings.lines.total),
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
				isKnown: habit.isKnown,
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
			habit.isKnown &&
				isReading &&
				(beside ? next.now !== "" && overflows : true),
		);
		hint.toggleAttribute("data-on", !habit.isKnown && isReading && overflows);
		for (const row of rows.querySelectorAll<HTMLElement>("[data-line]")) {
			row.toggleAttribute("data-now", row.dataset.line === next.now);
		}
		if (!beside) split.describe();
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
		if (grab) return;
		if (isLooking && !split.isDragging()) {
			isLooking = false;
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
		isLooking = false;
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

	let grab: {
		pointer: number;
		startY: number;
		lastY: number;
		from: number;
		isDragging: boolean;
	} | null = null;
	let droppedAt = 0;

	const onDown = (event: PointerEvent) => {
		const isOnButton =
			event.target instanceof Element && event.target.closest("button, a");
		if (event.button !== 0 || !event.isPrimary || isOnButton || !shift) return;
		grab = {
			pointer: event.pointerId,
			startY: event.clientY,
			lastY: event.clientY,
			from: filmTop,
			isDragging: false,
		};
	};
	const onMove = (event: PointerEvent) => {
		if (!grab || !shift || grab.pointer !== event.pointerId) return;
		const moved = event.clientY - grab.startY;
		if (!grab.isDragging) {
			if (Math.abs(moved) < DRAG_FROM) return;
			grab.isDragging = true;
			grab.startY += Math.sign(moved) * DRAG_FROM;
			grab.lastY = event.clientY;
			frame.setPointerCapture(event.pointerId);
			delete film.dataset.glides;
		}
		const wanted = grab.from + event.clientY - grab.startY;
		const { least, most } = shift;
		const top = least < most ? clamp(wanted, least, most) : shift.top;
		moveFilm(top);
		// The photo is at its end, so the finger moves the page from here.
		if (top !== wanted && event.pointerType !== "mouse") {
			window.scrollBy(0, grab.lastY - event.clientY);
			grab.startY += wanted - top;
		}
		grab.lastY = event.clientY;
	};
	const onUp = (event: PointerEvent) => {
		if (!grab || grab.pointer !== event.pointerId) return;
		const { isDragging } = grab;
		grab = null;
		if (!isDragging || !shift || !paper) return;
		droppedAt = event.timeStamp;
		settle(filmTop - shift.top, shift, paper);
	};

	function settle(by: number, from: Shift, at: Paper) {
		const result = afterDrag(by, from, at, habit);
		if (result === "look") {
			isLooking = true;
			return;
		}
		if (result) {
			const wasKnown = habit.isKnown;
			setHabit(result);
			if (!wasKnown && result.isKnown) settings.onLinedUp();
		}
		follow();
	}

	function setHabit(next: PrintHabit) {
		habit = next;
		keepPrintHabit(settings.chainKey, next);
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
			const chainKey = next.chainKey ?? settings.chainKey;
			if (chainKey !== settings.chainKey) habit = readPrintHabit(chainKey);
			settings = { ...settings, ...next };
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
