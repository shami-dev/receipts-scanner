import { CaretDownIcon } from "~/components/icons";
import { LISTED_PRODUCTS } from "~/lib/product-list";
import type { ItemPlace } from "~/lib/receipt-draft";
import {
	CATEGORY_DISPLAY_NAMES,
	type CategoryId,
	canonicalizeSubcategory,
	getSubcategoriesForCategory,
	subcategoryById,
	subcategoryIdFor,
} from "~/lib/receipt-taxonomy";

/** The categories in the product list's order: what people buy most comes first. */
const CATEGORIES: readonly CategoryId[] = [
	...new Set(LISTED_PRODUCTS.map((product) => product.category)),
];

interface CategorySelectProps {
	id: string;
	place: ItemPlace;
	onChange: (place: ItemPlace) => void;
	/** The id of the note under the field. */
	describedBy?: string;
	/** Inside a `Cell`, which has the label in the field. */
	isCell?: boolean;
}

/**
 * Where a product that isn't on the list goes: one select for its category and
 * subcategory together, as the second always says the first.
 *
 * Native, so a phone shows its own picker. It wears the same caret as
 * `Combobox`, since daisyUI's would be a second kind of arrow in the form.
 */
export function CategorySelect({
	id,
	place,
	onChange,
	describedBy,
	isCell = false,
}: CategorySelectProps) {
	const chosen = canonicalizeSubcategory(place.category, place.subcategory);
	const namesIn = (category: CategoryId): readonly string[] => {
		const names = getSubcategoriesForCategory(category);
		// A retired one is offered to the item that has it, and to no other.
		return category !== place.category ||
			chosen === null ||
			names.some((name) => name === chosen)
			? names
			: [...names, chosen];
	};
	return (
		<span className="relative block">
			<select
				id={id}
				aria-describedby={describedBy}
				className={`w-full cursor-pointer pr-9 ${
					isCell
						? "cell-input"
						: `select select-bordered select-sm bg-none ${chosen === null ? "text-base-content/70" : ""}`
				}`}
				value={chosen === null ? "" : subcategoryIdFor(place.category, chosen)}
				onChange={(event) => {
					const picked = subcategoryById(event.target.value);
					if (picked) {
						onChange({ category: picked.category, subcategory: picked.name });
					}
				}}
			>
				{chosen === null && (
					<option value="" disabled>
						Choose a category
					</option>
				)}
				{CATEGORIES.map((category) => (
					<optgroup key={category} label={CATEGORY_DISPLAY_NAMES[category]}>
						{namesIn(category).map((name) => (
							<option key={name} value={subcategoryIdFor(category, name)}>
								{name}
							</option>
						))}
					</optgroup>
				))}
			</select>
			<span className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-1 flex h-7 w-7 items-center justify-center text-base-content/50">
				<CaretDownIcon aria-hidden className="h-3 w-3" />
			</span>
		</span>
	);
}
