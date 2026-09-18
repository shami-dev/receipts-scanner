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
			{/* The label text drops below `sm` — "Top subcategories" plus the
			 * full "All categories" label don't both fit the header at a
			 * 320px phone, and `PanelCard`'s header wraps them onto two lines
			 * rather than shrink either past its content width. The funnel
			 * glyph plus caret still read as "this opens a filter" on their
			 * own, and `aria-label` keeps the same accessible name the
			 * visible label gives it from `sm`. */}
			<Menu.Trigger
				aria-label={`Filter by category: ${activeLabel}`}
				className="field-trigger focus-ring max-sm:min-h-11 shrink-0 cursor-pointer flex-nowrap gap-2 whitespace-nowrap font-semibold text-sm"
			>
				<FunnelIcon aria-hidden className="h-4 w-4" />
				<span className="hidden sm:inline">{activeLabel}</span>
				<CaretDownIcon aria-hidden className="h-4 w-4" />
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
								className="flex cursor-pointer items-center gap-2 rounded-field px-3 py-2 font-semibold text-sm data-highlighted:bg-wash"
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
									className="flex cursor-pointer items-center gap-2 rounded-field px-3 py-2 font-semibold text-sm data-highlighted:bg-wash"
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
