import { useEffect, useRef } from "react";

/**
 * Says how tall a page's own bottom bar is, for a toast on a phone to come out
 * above it (`--save-bar`, read by `toast-tray` in `styles/shell.css`).
 */
export function useBarHeight() {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const bar = ref.current;
		if (!bar) return;
		const root = document.documentElement;
		const observer = new ResizeObserver(() =>
			root.style.setProperty("--save-bar", `${bar.offsetHeight}px`),
		);
		observer.observe(bar);
		return () => {
			observer.disconnect();
			root.style.removeProperty("--save-bar");
		};
	}, []);
	return ref;
}
