/**
 * Two bits of help for the Size field: units to pick for a bare number, and a
 * word about a size that looks mistyped. Neither ever stops a save.
 */

import { formatCurrency } from "~/lib/format";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { amountBought, linePackSize, measureLabel } from "~/lib/pack-size";
import {
	BASE_UNITS_PER,
	pricePerMeasureCents,
	readTypedPackSize,
} from "~/lib/product-name";
import type { CategoryId, SubcategoryName } from "~/lib/receipt-taxonomy";

type PlacedLine = Pick<
	ExtractedReceiptItem,
	"unit" | "category" | "subcategory"
>;

const DRINKS: CategoryId = "BEVERAGES";

/** Food mostly sold by volume, outside the drinks. */
const LIQUID_FOOD: ReadonlySet<string> = new Set<SubcategoryName>([
	"Milk & Cream",
	"Plant-Based Dairy",
	"Sauces, Oils & Vinegar",
	"Ice Cream & Frozen Desserts",
]);

const isLiquid = (item: PlacedLine) =>
	item.category === DRINKS
		? item.subcategory !== ("Coffee & Tea" satisfies SubcategoryName)
		: LIQUID_FOOD.has(item.subcategory);

const EGGS: SubcategoryName = "Eggs";

const BARE_NUMBER = /^\s*(\d+(?:[.,]\d+)?)\s*$/;

/**
 * Sizes to pick from while the text is a number with no unit: "180 g",
 * "180 ml", "180 pieces" for `180`. The likeliest comes first. Small and
 * decimal numbers are read as kilos or litres, as nobody buys 1.5 g of rice.
 */
export function sizeSuggestions(text: string, item: PlacedLine): string[] {
	const written = BARE_NUMBER.exec(text)?.[1].replace(",", ".");
	if (written === undefined) return [];
	const large = Number(written) >= 10 && !written.includes(".");
	const weight = large ? "g" : "kg";
	const volume = large ? "ml" : "l";

	const units = () => {
		if (item.unit !== "pieces") return [item.unit === "kg" ? weight : volume];
		const measures = isLiquid(item) ? [volume, weight] : [weight, volume];
		return item.subcategory === EGGS
			? ["pieces", ...measures]
			: [...measures, "pieces"];
	};
	return units()
		.map((unit) => `${written} ${unit}`)
		.filter((size) => readTypedPackSize(size) !== null);
}

/**
 * Where a price per kg or l stops being believable, in cents. Bottled water and
 * salt cost more than the first even in the largest pack; past the second is
 * where `1.5 ml` lands when 1.5 l was meant.
 */
const TOO_LOW_CENTS = 5;
const TOO_HIGH_CENTS = 20_000;

/** Food that can really cost more than that: saffron, vitamins. */
const DEAR_FOOD: ReadonlySet<string> = new Set<SubcategoryName>([
	"Spices & Herbs",
	"Fresh Herbs",
	"Vitamins & Supplements",
]);

export interface UnlikelySize {
	/** "Only €0.01 per kg". */
	message: string;
	/** The size probably meant, as it can be typed: "180 g". */
	suggestion: string;
}

/**
 * Says so when a size makes the price per kg or l absurd and the same number in
 * the next unit makes it ordinary: 180 kg of cheese for €1.40. Judged on the
 * price before any discount, so a bargain isn't taken for a slip.
 */
export function unlikelySize(
	item: ExtractedReceiptItem,
	currency: string,
): UnlikelySize | null {
	const bought = amountBought(item);
	if (bought === null || bought.per === "piece" || item.grossPriceCents <= 0) {
		return null;
	}
	const perUnit =
		(item.grossPriceCents * BASE_UNITS_PER[bought.per]) /
		bought.totalInBaseUnit;
	const tooLow = perUnit < TOO_LOW_CENTS;
	const tooHigh = perUnit > TOO_HIGH_CENTS && !DEAR_FOOD.has(item.subcategory);
	if (!tooLow && !tooHigh) return null;

	const label =
		item.unit === "pieces"
			? linePackSize(item)?.label
			: `${item.quantity} ${item.unit}`;
	const suggestion = label && otherUnit(label, tooLow);
	const meant = suggestion ? readTypedPackSize(suggestion) : null;
	if (!suggestion || meant === null) return null;
	const meantPerUnit = pricePerMeasureCents(item.grossPriceCents, {
		per: meant.per,
		totalInBaseUnit:
			meant.totalInBaseUnit *
			(item.unit === "pieces" ? (item.quantity ?? 1) : 1),
	});
	if (meantPerUnit < TOO_LOW_CENTS || meantPerUnit > TOO_HIGH_CENTS) {
		return null;
	}

	const cents = Math.round(perUnit);
	const price = `${formatCurrency(Math.max(cents, 1), currency)} ${measureLabel(bought)}`;
	return {
		message: tooHigh
			? `${price} is high`
			: `${cents < 1 ? "Less than" : "Only"} ${price}`,
		suggestion,
	};
}

/**
 * `180 kg` as `180 g`, or the other way round. A two-digit number of litres is
 * a can or a glass bottle in centilitres. `null` for a multipack or a drained
 * weight, where one slip doesn't explain the whole size.
 */
function otherUnit(label: string, smaller: boolean): string | null {
	const [, amount, unit] = /^(\S+) (kg|g|l|ml)$/.exec(label) ?? [];
	if (amount === undefined) return null;
	if (!smaller) {
		return unit === "g" ? `${amount} kg` : unit === "ml" ? `${amount} l` : null;
	}
	if (unit === "kg") return `${amount} g`;
	if (unit !== "l") return null;
	return Number(amount) >= 10 && Number(amount) < 100
		? `${amount} cl`
		: `${amount} ml`;
}
