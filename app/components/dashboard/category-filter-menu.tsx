import { Menu } from "@base-ui/react/menu";
import { CategorySwatch } from "~/components/dashboard/category-swatch";
import { CaretDownIcon, CheckIcon, FunnelIcon } from "~/components/icons";
import { CATEGORY_COLOR_VAR, UNCATEGORISED } from "~/lib/category-visuals";
import { isValidCategoryId } from "~/lib/receipt-taxonomy";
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
 * "Top subcategories"' category filter: a plain text button in the section's
 * header, reading the current choice. Unfiltered it carries a funnel; with a
 * category picked, that category's swatch takes the funnel's place and the name
 * goes medium, so a narrowed list says so at a glance.
 *
 * Built on Base UI's `Menu` (the library `Combobox` already uses here) rather
 * than the CSS-anchor-positioned popover pattern in `theme-menu.tsx` — that
 * pattern shares one static `anchor-name` per component, fine for a nav
 * singleton, but this list renders more than once on one page in the `/dev/flow-c`
 * gallery, and two instances of the same static anchor name can't both
 * position correctly. `Menu` positions through Floating UI instead, so
 * instance count doesn't matter.
 */
export function CategoryFilterMenu({
	categories,
	activeId,
	onChange,
}: CategoryFilterMenuProps) {
	const active = categories.find((category) => category.id === activeId);
	const label = active?.label ?? "All categories";

	return (
		<Menu.Root>
			<Menu.Trigger
				aria-label={`Filter by category: ${label}`}
				className="focus-ring inline-flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-field text-sm hover:underline"
			>
				{active ? (
					<CategorySwatch
						colorVar={
							isValidCategoryId(active.id)
								? CATEGORY_COLOR_VAR[active.id]
								: UNCATEGORISED.colorVar
						}
					/>
				) : (
					<FunnelIcon aria-hidden className="h-4 w-4 shrink-0" />
				)}
				<span className={`truncate ${active ? "font-medium" : ""}`}>
					{label}
				</span>
				<CaretDownIcon aria-hidden className="h-3 w-3 shrink-0" />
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
								className="flex cursor-pointer items-center gap-2 rounded-field px-3 py-3 font-semibold text-sm data-highlighted:bg-wash md:py-2"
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
									className="flex cursor-pointer items-center gap-2 rounded-field px-3 py-3 font-semibold text-sm data-highlighted:bg-wash md:py-2"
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
