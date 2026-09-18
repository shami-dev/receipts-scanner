import { useEffect, useId, useRef } from "react";
import {
	type FetcherWithComponents,
	useFetcher,
	useRouteLoaderData,
} from "react-router";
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

/**
 * The cookie-backed theme setting plus the fetcher driving it. Each caller
 * (the standalone `ThemeMenu` and `ThemeOptions`, embedded inside
 * `UserMenu`'s panel on mobile) gets its own fetcher instance; only one of
 * the two is ever visible at a given viewport width, and both converge on
 * the same value once the root loader revalidates after a successful post.
 */
function useThemeSetting() {
	const fetcher = useFetcher();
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

	return { current, fetcher };
}

/** The Light / Dark / System list, as a semantic option list of submit buttons. */
function ThemeOptionsList({
	current,
	fetcher,
	onSelect,
}: {
	current: Setting;
	fetcher: FetcherWithComponents<unknown>;
	onSelect: () => void;
}) {
	return (
		<fetcher.Form method="post" action="/resources/theme">
			<ul>
				{SETTING_OPTIONS.map((setting) => {
					const Glyph = SETTING_ICON[setting];
					const active = setting === current;
					return (
						<li key={setting}>
							<button
								type="submit"
								name="theme"
								value={setting}
								aria-pressed={active}
								className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-sm text-left hover:bg-wash"
								onClick={onSelect}
							>
								<Glyph aria-hidden className="h-4 w-4" />
								{SETTING_LABEL[setting]}
								{active && (
									<CheckIcon aria-hidden className="ml-auto h-4 w-4" />
								)}
							</button>
						</li>
					);
				})}
			</ul>
		</fetcher.Form>
	);
}

/**
 * The theme option list, self-contained: reads/writes the setting itself via
 * `useThemeSetting`. Used inside `UserMenu`'s own panel on mobile, where it
 * needs no trigger or popover of its own.
 */
export function ThemeOptions({ onSelect }: { onSelect: () => void }) {
	const { current, fetcher } = useThemeSetting();
	return (
		<ThemeOptionsList current={current} fetcher={fetcher} onSelect={onSelect} />
	);
}

export function ThemeMenu() {
	const { current, fetcher } = useThemeSetting();
	const panelRef = useRef<HTMLDivElement>(null);
	const panelId = useId();

	const CurrentIcon = SETTING_ICON[current];

	return (
		<>
			<button
				type="button"
				popoverTarget={panelId}
				className="btn btn-square btn-ghost btn-sm focus-ring [anchor-name:--theme-menu]"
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
				<ThemeOptionsList
					current={current}
					fetcher={fetcher}
					onSelect={() => panelRef.current?.hidePopover()}
				/>
			</div>
		</>
	);
}
