import { Menu } from "@base-ui/react/menu";
import { CaretDownIcon, CheckIcon, FunnelIcon } from "~/components/icons";
import type { CategoryFilterOption } from "~/lib/subcategory-breakdown";

/** The "All categories" option's value — no category id collides with it. */
const ALL_CATEGORIES = "";

interface CategoryFilterMenuProps {
	categories: CategoryFilterOption[];
	/** `""` for "All categories". */
	activeId: string;
	onChange: (id: string) => void;
}

/**
 * "By subcategory"'s category scope, as a menu button rather than the native
 * `<select>` it replaces: the trigger reads just the current choice beside a
 * funnel glyph — the glyph already says "this is a filter", so there's no
 * "Filtered by:" label to repeat it. That label used to push the trigger wide
 * enough to wrap onto its own line under the "By subcategory" title on a
 * phone-width header; dropping it keeps both on one line down to the
 * narrowest panel this app renders.
 *
 * Built on Base UI's `Menu` (the library `Combobox` already uses here) rather
 * than the CSS-anchor-positioned popover pattern in `theme-menu.tsx` — that
 * pattern shares one static `anchor-name` per component, fine for a nav
 * singleton, but this panel renders twice on one page in the `/dev/flow-c`
 * gallery, and two instances of the same static anchor name can't both
 * position correctly. `Menu` positions through Floating UI instead, so
 * instance count doesn't matter.
 *
 * This also answers why the row-expand caret and the old select's caret used
 * to look different: a native `<select>`'s arrow is the browser's own glyph,
 * not this app's Phosphor icon set. Both carets are `CaretDownIcon` now.
 */
export function CategoryFilterMenu({
	categories,
	activeId,
	onChange,
}: CategoryFilterMenuProps) {
	const activeLabel =
		categories.find((category) => category.id === activeId)?.label ??
		"All categories";

	return (
		<Menu.Root>
			<Menu.Trigger className="btn btn-ghost btn-sm gap-2 font-normal text-base-content/70">
				<FunnelIcon aria-hidden className="h-4 w-4" />
				{activeLabel}
				<CaretDownIcon aria-hidden className="h-3 w-3" />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className="min-w-48 rounded-box border border-hairline bg-base-100 p-1 shadow-lg">
						{/* `closeOnClick` defaults to false on a radio item (Base UI
						 * assumes a radio group might stay open for further picks) —
						 * this filter is single-choice, so picking one should close
						 * the menu like the old select's option list did. */}
						<Menu.RadioGroup value={activeId} onValueChange={onChange}>
							<Menu.RadioItem
								value={ALL_CATEGORIES}
								closeOnClick
								className="flex cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-sm data-highlighted:bg-wash"
							>
								<span className="flex-1">All categories</span>
								<Menu.RadioItemIndicator className="flex h-4 w-4 items-center justify-center">
									<CheckIcon aria-hidden className="h-4 w-4" />
								</Menu.RadioItemIndicator>
							</Menu.RadioItem>
							{categories.map((category) => (
								<Menu.RadioItem
									key={category.id}
									value={category.id}
									closeOnClick
									className="flex cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-sm data-highlighted:bg-wash"
								>
									<span className="flex-1">{category.label}</span>
									<Menu.RadioItemIndicator className="flex h-4 w-4 items-center justify-center">
										<CheckIcon aria-hidden className="h-4 w-4" />
									</Menu.RadioItemIndicator>
								</Menu.RadioItem>
							))}
						</Menu.RadioGroup>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
