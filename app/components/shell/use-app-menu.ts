import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { type MenuName, type MenuView, menuOf } from "~/lib/app-menu";

/** From here the menu is in the header; keep with `--breakpoint-wide`. */
const WIDE = "(width >= 43.75rem)";

/**
 * Which view of which menu is open, and what goes with opening and closing:
 * the focus goes to the view's heading and back to the button that opened it,
 * Escape closes, and so does moving to another page or turning the phone (the
 * menu would otherwise jump from one bar to the other). `hold` keeps it open
 * while the account is being deleted.
 *
 * Not the Popover API: a popover sits in the top layer, over the very bar the
 * paper has to come out of.
 */
export function useAppMenu() {
	const [view, setView] = useState<MenuView | null>(null);
	// Read when a menu opens; it closes when this changes.
	const [wide, setWide] = useState(false);
	const openView = useRef<MenuView | null>(null);
	const held = useRef(false);
	const headerRef = useRef<HTMLElement>(null);
	const frameRef = useRef<HTMLDivElement>(null);
	const location = useLocation();

	const show = useCallback((next: MenuView | null) => {
		if (held.current || openView.current === next) return;
		if (openView.current === null) setWide(window.matchMedia(WIDE).matches);
		openView.current = next;
		setView(next);
	}, []);
	const close = useCallback(() => show(null), [show]);
	const toggle = useCallback(
		(menu: MenuName) => {
			const open = openView.current;
			show(open !== null && menuOf(open) === menu ? null : menu);
		},
		[show],
	);
	const hold = useCallback((busy: boolean) => {
		held.current = busy;
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: every new location closes the menu, whatever it is
	useEffect(() => close(), [location, close]);

	const wasOpen = useRef<MenuView | null>(null);
	useEffect(() => {
		const before = wasOpen.current;
		wasOpen.current = view;
		const frame = frameRef.current;
		if (!frame) return;
		if (view) {
			frame
				.querySelector<HTMLElement>("[data-menu-heading]")
				?.focus({ preventScroll: true });
			return;
		}
		if (!before) return;
		// Only if the focus was lost with the menu: a tap on a link has already
		// moved it somewhere better.
		if (document.activeElement && document.activeElement !== document.body) {
			return;
		}
		// Two buttons open Add, one in each bar; the one on screen gets it.
		for (const button of frame.querySelectorAll<HTMLElement>(
			`[data-menu-button="${menuOf(before)}"]`,
		)) {
			if (button.getClientRects().length > 0) {
				button.focus({ preventScroll: true });
				return;
			}
		}
	}, [view]);

	const isOpen = view !== null;
	useEffect(() => {
		if (!isOpen) return;
		const width = window.matchMedia(WIDE);
		const bottom = headerRef.current?.getBoundingClientRect().bottom ?? 64;
		frameRef.current?.style.setProperty(
			"--menu-top",
			`${Math.max(0, Math.round(bottom))}px`,
		);
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			close();
		};
		document.addEventListener("keydown", onKey);
		width.addEventListener("change", close);
		return () => {
			document.removeEventListener("keydown", onKey);
			width.removeEventListener("change", close);
		};
	}, [isOpen, close]);

	return { view, wide, show, close, toggle, hold, headerRef, frameRef };
}
