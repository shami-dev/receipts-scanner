import { useEffect, useId } from "react";
import { useFetcher, useRouteLoaderData } from "react-router";
import {
	type LineIcon,
	MoonLine,
	ScreenLine,
	SunLine,
} from "~/components/line-icons";
import {
	isSetting,
	SETTING_LABEL,
	SETTING_OPTIONS,
	type Setting,
} from "~/lib/theme";
import type { loader as rootLoader } from "~/root";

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

const SETTING_ICON: Record<Setting, LineIcon> = {
	winter: SunLine,
	night: MoonLine,
	system: ScreenLine,
};

/**
 * Light, Dark or System, in the account menu: three buttons that post to
 * `/resources/theme`.
 *
 * The current setting comes from the root loader (the theme cookie; `null` =
 * follow the OS). Clicking posts the choice; the fetcher's revalidation then
 * re-runs the root loader so the server-rendered `<html data-theme>` catches
 * up.
 *
 * `<html data-theme>` is React-controlled (rendered from loader data in
 * `root.tsx`), but React only re-asserts it when the loader value *changes* — a
 * failed POST leaves the value untouched. So the DOM is reconciled to the
 * resolved setting in an effect rather than a one-shot submit handler: while the
 * fetcher is in flight `current` is the optimistic choice, and if the write
 * fails it falls back to the cookie value and the effect reverts the DOM.
 */
export function ThemePicker() {
	const fetcher = useFetcher();
	const labelId = useId();
	const cookieTheme =
		useRouteLoaderData<typeof rootLoader>("root")?.theme ?? null;

	// The pending choice while the fetcher is in flight, else the persisted one.
	const pending = fetcher.formData?.get("theme");
	const current: Setting = isSetting(pending)
		? pending
		: (cookieTheme ?? "system");

	useEffect(() => {
		applyTheme(current);
	}, [current]);

	return (
		<fetcher.Form method="post" action="/resources/theme" className="px-2">
			<p id={labelId} className="mb-2">
				Appearance
			</p>
			<fieldset
				aria-labelledby={labelId}
				className="grid grid-cols-3 gap-[3px] rounded-[13px] bg-ink/9 p-[3px]"
			>
				{SETTING_OPTIONS.map((setting) => {
					const Glyph = SETTING_ICON[setting];
					return (
						<button
							key={setting}
							type="submit"
							name="theme"
							value={setting}
							aria-pressed={setting === current}
							className="press-ink flex h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-key font-medium leading-5 aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-paper"
						>
							<Glyph className="size-5" />
							{SETTING_LABEL[setting]}
						</button>
					);
				})}
			</fieldset>
		</fetcher.Form>
	);
}
