import {
	FOOD_GROUP_COLOR,
	type FoodPicture,
	foodGroupOf,
	foodPicture,
} from "~/lib/foods";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { productOf } from "~/lib/product-filing";
import { isNotFood, subcategoryIdFor } from "~/lib/receipt-taxonomy";

/** The drawing of an item under review, and its food group's colour. */
export function itemLook(item: ExtractedReceiptItem): {
	picture: FoodPicture;
	color: string;
} {
	const group =
		item.pantryRelevant === false || isNotFood(item)
			? "household"
			: foodGroupOf(subcategoryIdFor(item.category, item.subcategory));
	return {
		picture: foodPicture(productOf(item) ?? "", group),
		color: FOOD_GROUP_COLOR[group],
	};
}
