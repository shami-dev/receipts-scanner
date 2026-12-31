/**
 * Theme vocabulary shared by the client menu, the resource route and the
 * server cookie helper. Pure — no server imports — so `theme-picker.tsx` can
 * pull it into the browser bundle.
 *
 * `Theme` is a pinned choice that gets written to a cookie. `Setting` adds
 * `"system"` — the menu's third option, meaning "no cookie, follow the OS".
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

/** The theme menu's items, in display order. */
export const SETTING_OPTIONS: readonly Setting[] = [
	"winter",
	"night",
	"system",
];

/** The theme menu's item labels. */
export const SETTING_LABEL: Record<Setting, string> = {
	winter: "Light",
	night: "Dark",
	system: "System",
};
