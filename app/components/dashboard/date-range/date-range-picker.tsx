import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CalendarBlankIcon, CaretDownIcon } from "~/components/icons";
import { loadChunk } from "~/lib/load-chunk";
import { PresetMenu } from "./preset-menu";

// The calendar is most of this control's code and few visits open it, so it is
// fetched when the popover opens — ahead of the "Custom range…" click.
const importCalendar = () => import("./custom-range-panel");
/** A custom range across two years: on a phone it needs the calendar glyph's room. */
const LONG_LABEL = 22;

type Calendar = Awaited<ReturnType<typeof importCalendar>>["CustomRangePanel"];

/**
 * The dashboard's period control: a menu-button in the sticky header that opens
 * a controlled popover. First view is the preset list; "Custom range…" swaps in
 * a calendar. Built as a plain positioned `<div>` rather than a daisyUI
 * `dropdown` because it has two views and needs real open/close, Escape and
 * click-outside handling — daisyUI's CSS `:focus-within` dropdown fights the
 * calendar's own interactions.
 *
 * `shadow-lg` on the panel is a deliberate exception to the dashboard's flat
 * convention: it floats over scrolling content and needs a lift cue.
 */
interface DateRangePickerProps {
	/** Current `?range=` value — drives the active check in the preset list. */
	activeId: string;
	/** The button face, e.g. "September 2026", "Last 3 months", "All time". */
	buttonLabel: string;
	/** `?from` / `?to` when a custom range is active, else "" — seeds the calendar. */
	customFrom: string;
	customTo: string;
	/** Href for a preset's own link — the caller's `withParams(searchParams, { range: id })`. */
	presetHref: (id: string) => string;
	/** The page's current params with `range`/`from`/`to` stripped — carried as the custom-range form's hidden fields so the rest of the query survives the submit. */
	customRangeParams: URLSearchParams;
	/**
	 * The dashboard's title row: 36px from `lg` and 44px below it, a lighter face
	 * and caret, and a label that shortens rather than widen the row. Without it,
	 * the 32px control of a filter toolbar.
	 */
	titleRow?: boolean;
}

export function DateRangePicker({
	activeId,
	buttonLabel,
	customFrom,
	customTo,
	presetHref,
	customRangeParams,
	titleRow = false,
}: DateRangePickerProps) {
	const [open, setOpen] = useState(false);
	const [view, setView] = useState<"presets" | "calendar">("presets");
	const [CustomRangePanel, setCustomRangePanel] = useState<Calendar | null>(
		null,
	);
	/** Counts the times the popover was opened. */
	const openingRef = useRef(0);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const panelId = useId();

	function close() {
		setOpen(false);
	}

	// The presets stay up until the calendar is here, and for good if it can't
	// be fetched: offline, a range picked in it couldn't be loaded either.
	async function showCalendar() {
		const opening = openingRef.current;
		try {
			const panel = (await loadChunk(importCalendar)).CustomRangePanel;
			// Closed and opened again meanwhile: that click was for the last time.
			if (openingRef.current !== opening) return;
			setCustomRangePanel(() => panel);
			setView("calendar");
		} catch (error) {
			console.error("Couldn't load the calendar", error);
		}
	}

	// Close on a click anywhere outside the panel and the trigger.
	useEffect(() => {
		if (!open) return;
		function onPointerDown(event: PointerEvent) {
			const target = event.target as Node;
			if (
				panelRef.current?.contains(target) ||
				triggerRef.current?.contains(target)
			) {
				return;
			}
			setOpen(false);
		}
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open]);

	// Escape closes and returns focus to the trigger.
	useEffect(() => {
		if (!open) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") {
				setOpen(false);
				triggerRef.current?.focus();
			}
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [open]);

	// Tabbing (or Shift-Tab) past the panel's edge would otherwise leave it open
	// with focus lost in the page behind it — close once focus settles outside
	// the panel and the trigger. The rAF lets focus land first, so an internal
	// view switch (which briefly drops focus to the body) doesn't trip it.
	// Non-modal, so no full focus trap.
	useEffect(() => {
		if (!open) return;
		function onFocusOut() {
			requestAnimationFrame(() => {
				const active = document.activeElement;
				if (
					!panelRef.current ||
					panelRef.current.contains(active) ||
					triggerRef.current?.contains(active)
				) {
					return;
				}
				setOpen(false);
			});
		}
		const panel = panelRef.current;
		panel?.addEventListener("focusout", onFocusOut);
		return () => panel?.removeEventListener("focusout", onFocusOut);
	}, [open]);

	// Land focus inside the panel on open and on each view switch — imperatively,
	// so no `autoFocus` prop (Biome a11y). `view` is a dependency precisely
	// because the target element changes when the view does, though the effect
	// body reads it only through the DOM. A layout effect, so focus is back inside
	// before the check above looks: the calendar arrives outside any click, when
	// ordinary effects can run a frame late, and the popover would close.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run on view switch is intentional
	useLayoutEffect(() => {
		if (!open) return;
		panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
	}, [open, view]);

	// Close before the URL change: React Router runs the navigation in a
	// transition, and a `setOpen(false)` batched with it would be deferred until
	// the loader resolves, leaving the popover hanging open through the reload.
	// Runs from the preset `<Link>`'s own `onClick` and the custom-range
	// `<Form>`'s `onSubmit`, ahead of each one's own navigation.
	function closeBeforeNavigate() {
		flushSync(() => setOpen(false));
	}

	const longLabel = titleRow && buttonLabel.length > LONG_LABEL;

	return (
		<div className={`relative ${longLabel ? "min-w-0" : "shrink-0"}`}>
			<button
				ref={triggerRef}
				type="button"
				className={`field-trigger focus-ring max-w-full cursor-pointer gap-2 whitespace-nowrap text-sm ${
					titleRow
						? "min-h-11 font-medium lg:min-h-9"
						: "max-sm:min-h-11 font-semibold"
				}`}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				onClick={() => {
					if (open) {
						setOpen(false);
					} else {
						openingRef.current++;
						setView("presets");
						setOpen(true);
						// Only a head start: a failure is dealt with when it's needed.
						importCalendar().catch(() => undefined);
					}
				}}
			>
				<CalendarBlankIcon
					aria-hidden
					className={`h-4 w-4 shrink-0 ${longLabel ? "max-sm:hidden" : ""}`}
				/>
				<span className="sr-only">Date range: </span>
				<span className="truncate">{buttonLabel}</span>
				<CaretDownIcon
					aria-hidden
					className={`shrink-0 ${titleRow ? "h-3 w-3" : "h-4 w-4"}`}
				/>
			</button>

			{open && (
				<div
					ref={panelRef}
					id={panelId}
					role="dialog"
					aria-label="Select a date range"
					tabIndex={-1}
					className="absolute top-full right-0 z-50 mt-2 w-88 max-w-[calc(100vw-2rem)] rounded-box border border-hairline bg-base-100 shadow-lg"
				>
					{view === "presets" || !CustomRangePanel ? (
						<PresetMenu
							activeId={activeId}
							presetHref={presetHref}
							onNavigate={closeBeforeNavigate}
							onCustom={() => void showCalendar()}
						/>
					) : (
						<CustomRangePanel
							initialFrom={customFrom}
							initialTo={customTo}
							hiddenParams={customRangeParams}
							onBack={() => setView("presets")}
							onCancel={close}
							onNavigate={closeBeforeNavigate}
						/>
					)}
				</div>
			)}
		</div>
	);
}
