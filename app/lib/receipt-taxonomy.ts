/**
 * Receipt taxonomy: allowed category IDs and subcategory names for extraction.
 * Used to validate OpenAI model output and to look up or create DB entities.
 */

export const CATEGORY_IDS = [
	"PROD", // Produce
	"DAIRY",
	"BAKERY",
	"MEAT",
	"FROZEN",
	"BEVERAGES",
	"PANTRY",
	"CLEANING",
	"PERSONAL",
	"OTHER",
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

/** Display names for categories (UI labels). */
export const CATEGORY_DISPLAY_NAMES: Record<CategoryId, string> = {
	PROD: "Produce",
	DAIRY: "Dairy",
	BAKERY: "Bakery",
	MEAT: "Meat",
	FROZEN: "Frozen",
	BEVERAGES: "Beverages",
	PANTRY: "Pantry",
	CLEANING: "Cleaning",
	PERSONAL: "Personal",
	OTHER: "Other",
};

/** Subcategory names per category (non-exhaustive; model may return others we accept). */
export const SUBCATEGORIES_BY_CATEGORY: Record<CategoryId, readonly string[]> =
	{
		PROD: ["Vegetables", "Fruits", "Herbs", "Salad", "Organic"],
		DAIRY: ["Milk", "Cheese", "Yogurt", "Butter", "Cream", "Eggs"],
		BAKERY: ["Bread", "Pastries", "Cakes", "Cookies", "Breakfast"],
		MEAT: ["Beef", "Pork", "Poultry", "Fish", "Deli", "Seafood"],
		FROZEN: ["Ice Cream", "Frozen Meals", "Frozen Vegetables", "Frozen Fruits"],
		BEVERAGES: ["Water", "Juice", "Soft Drinks", "Coffee", "Tea", "Alcohol"],
		PANTRY: ["Pasta", "Rice", "Canned", "Sauces", "Oils", "Spices", "Snacks"],
		CLEANING: ["Detergent", "Soap", "Paper", "Bags", "Household"],
		PERSONAL: ["Cosmetics", "Hygiene", "Pharmacy"],
		OTHER: ["Miscellaneous", "Uncategorized"],
	};

const CATEGORY_SET = new Set<string>(CATEGORY_IDS);

/**
 * Validates that a category ID is in the allowed taxonomy.
 */
export function isValidCategoryId(value: unknown): value is CategoryId {
	return typeof value === "string" && CATEGORY_SET.has(value);
}

/**
 * Validates that a subcategory name is allowed (either in the map or we accept it for flexibility).
 * For strict validation, only allow SUBCATEGORIES_BY_CATEGORY values.
 */
export function isValidSubcategory(value: unknown): value is string {
	if (typeof value !== "string" || value.trim() === "") return false;
	// Accept any non-empty string; optionally tighten to ALL_SUBCATEGORIES
	return true;
}

/**
 * Returns the list of allowed subcategory names for a category (for prompts).
 */
export function getSubcategoriesForCategory(
	categoryId: CategoryId,
): readonly string[] {
	return SUBCATEGORIES_BY_CATEGORY[categoryId] ?? [];
}
