import { useEffect } from "react";
import { useFetcher, useRouteLoaderData } from "react-router";
import {
	isSetting,
	NEXT_SETTING,
	SETTING_ACTION_LABEL,
	type Setting,
} from "~/lib/theme";
import type { loader as rootLoader } from "~/root";

/**
 * Three-way theme control in the app nav: winter → night → system → winter.
 *
 * The current setting comes from the root loader (the theme cookie; `null` =
 * follow the OS). Clicking posts the *next* setting to `/resources/theme`, which
 * writes (or clears) the cookie; the fetcher's revalidation then re-runs the
 * root loader so the server-rendered `<html data-theme>` catches up.
 *
 * `<html data-theme>` is React-controlled (rendered from loader data in
 * `root.tsx`), but React only re-asserts it when the loader value *changes* — a
 * failed POST leaves the value untouched. So the DOM is reconciled to the
 * resolved setting in an effect rather than a one-shot submit handler: while the
 * fetcher is in flight `current` is the optimistic choice, and if the write
 * fails it falls back to the cookie value and the effect reverts the DOM.
 *
 * Icons are temporary inline SVGs — PR 4 swaps in Phosphor `Sun`/`Moon`/`Monitor`.
 */
function applyTheme(setting: Setting) {
	const el = document.documentElement;
	if (setting === "system") {
		el.removeAttribute("data-theme");
		el.style.colorScheme = "";
	} else {
		el.dataset.theme = setting;
		el.style.colorScheme = setting === "night" ? "dark" : "light";
	}
}

export function ThemeToggle() {
	const fetcher = useFetcher();
	const cookieTheme =
		useRouteLoaderData<typeof rootLoader>("root")?.theme ?? null;

	// The pending choice while the fetcher is in flight, else the persisted one.
	const pending = fetcher.formData?.get("theme");
	const current: Setting = isSetting(pending)
		? pending
		: (cookieTheme ?? "system");
	const next = NEXT_SETTING[current];

	useEffect(() => {
		applyTheme(current);
	}, [current]);

	return (
		<fetcher.Form method="post" action="/resources/theme">
			<input type="hidden" name="theme" value={next} />
			<button
				type="submit"
				className="btn btn-square btn-ghost btn-sm"
				aria-label={SETTING_ACTION_LABEL[current]}
				title={SETTING_ACTION_LABEL[current]}
			>
				<ThemeIcon setting={current} />
			</button>
		</fetcher.Form>
	);
}

// Decorative — the button's `aria-label` carries the meaning. `aria-hidden` plus
// an inert `<title>` matches the existing inline-svg pattern in `marketing.tsx`
// and keeps Biome's noSvgWithoutTitle happy.
const ICON_TITLE: Record<Setting, string> = {
	winter: "Light theme",
	night: "Dark theme",
	system: "System theme",
};

function ThemeIcon({ setting }: { setting: Setting }) {
	return (
		<svg
			aria-hidden
			className="h-4 w-4"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			viewBox="0 0 24 24"
		>
			<title>{ICON_TITLE[setting]}</title>
			{setting === "winter" && (
				<>
					<circle cx="12" cy="12" r="4" />
					<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
				</>
			)}
			{setting === "night" && (
				<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
			)}
			{setting === "system" && (
				<>
					<rect x="2" y="4" width="20" height="14" rx="2" />
					<path d="M8 22h8M12 18v4" />
				</>
			)}
		</svg>
	);
}
