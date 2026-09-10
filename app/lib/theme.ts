/**
 * Theme vocabulary shared by the client toggle, the resource route and the
 * server cookie helper. Pure — no server imports — so `theme-toggle.tsx` can
 * pull it into the browser bundle.
 *
 * `Theme` is a pinned choice that gets written to a cookie. `Setting` adds
 * `"system"` — the toggle's third position, meaning "no cookie, follow the OS".
 */
export const THEME_VALUES = ["winter", "night"] as const;
export type Theme = (typeof THEME_VALUES)[number];

export type Setting = Theme | "system";

export function isTheme(value: unknown): value is Theme {
	return (
		typeof value === "string" &&
		(THEME_VALUES as readonly string[]).includes(value)
	);
}

export function isSetting(value: unknown): value is Setting {
	return isTheme(value) || value === "system";
}

/** The toggle cycles winter → night → system → winter. */
export const NEXT_SETTING: Record<Setting, Setting> = {
	winter: "night",
	night: "system",
	system: "winter",
};

/** `aria-label` / tooltip: names the state a press moves *to*. */
export const SETTING_ACTION_LABEL: Record<Setting, string> = {
	winter: "Switch to dark theme",
	night: "Switch to system theme",
	system: "Switch to light theme",
};
