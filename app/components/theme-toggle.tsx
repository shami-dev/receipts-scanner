import { useEffect } from "react";
import { useFetcher, useRouteLoaderData } from "react-router";
import { type Icon, MonitorIcon, MoonIcon, SunIcon } from "~/components/icons";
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

// Decorative — the button's `aria-label` carries the meaning.
const THEME_ICON: Record<Setting, Icon> = {
	winter: SunIcon,
	night: MoonIcon,
	system: MonitorIcon,
};

function ThemeIcon({ setting }: { setting: Setting }) {
	const Glyph = THEME_ICON[setting];
	return <Glyph aria-hidden className="h-4 w-4" />;
}
