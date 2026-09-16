import { useEffect, useId, useRef } from "react";
import { useFetcher, useRouteLoaderData } from "react-router";
import {
	CheckIcon,
	type Icon,
	MonitorIcon,
	MoonIcon,
	SunIcon,
} from "~/components/icons";
import {
	isSetting,
	SETTING_LABEL,
	SETTING_OPTIONS,
	type Setting,
} from "~/lib/theme";
import type { loader as rootLoader } from "~/root";

/**
 * The theme control in the app nav: a daisyUI Popover-API dropdown (no custom
 * open/close logic — the browser provides outside-click, Escape and top-layer
 * stacking) holding Light / Dark / System, each a submit button that posts to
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

const SETTING_ICON: Record<Setting, Icon> = {
	winter: SunIcon,
	night: MoonIcon,
	system: MonitorIcon,
};

export function ThemeMenu() {
	const fetcher = useFetcher();
	const cookieTheme =
		useRouteLoaderData<typeof rootLoader>("root")?.theme ?? null;
	const panelRef = useRef<HTMLDivElement>(null);
	const panelId = useId();

	// The pending choice while the fetcher is in flight, else the persisted one.
	const pending = fetcher.formData?.get("theme");
	const current: Setting = isSetting(pending)
		? pending
		: (cookieTheme ?? "system");

	useEffect(() => {
		applyTheme(current);
	}, [current]);

	const CurrentIcon = SETTING_ICON[current];

	return (
		<>
			<button
				type="button"
				popoverTarget={panelId}
				className="btn btn-square btn-ghost btn-sm [anchor-name:--theme-menu]"
				aria-label={`Theme: ${SETTING_LABEL[current]}`}
				title={`Theme: ${SETTING_LABEL[current]}`}
			>
				<CurrentIcon aria-hidden className="h-4 w-4" />
			</button>

			<div
				ref={panelRef}
				id={panelId}
				popover="auto"
				className="dropdown dropdown-end mt-2 min-w-44 rounded-box border border-hairline bg-base-100 p-2 shadow-lg [position-anchor:--theme-menu]"
			>
				<fetcher.Form method="post" action="/resources/theme">
					{SETTING_OPTIONS.map((setting) => {
						const Glyph = SETTING_ICON[setting];
						const active = setting === current;
						return (
							<button
								key={setting}
								type="submit"
								name="theme"
								value={setting}
								aria-pressed={active}
								className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-left text-sm hover:bg-wash"
								onClick={() => panelRef.current?.hidePopover()}
							>
								<Glyph aria-hidden className="h-4 w-4" />
								{SETTING_LABEL[setting]}
								{active && (
									<CheckIcon aria-hidden className="ml-auto h-4 w-4" />
								)}
							</button>
						);
					})}
				</fetcher.Form>
			</div>
		</>
	);
}
