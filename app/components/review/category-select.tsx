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
}

/**
 * Where a product that isn't on the list goes: one select for its category and
 * subcategory together, as the second always says the first.
 *
 * Native, so a phone shows its own picker. Its arrow is the cell's.
 */
export function CategorySelect({
	id,
	place,
	onChange,
	describedBy,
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
		<select
			id={id}
			aria-describedby={describedBy}
			className="cell-input cursor-pointer pr-9"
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
	);
}
