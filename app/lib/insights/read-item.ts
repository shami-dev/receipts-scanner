import {
	amountOf,
	asPacksSold,
	isTooMuch,
	packSizeFrom,
} from "~/lib/pack-size";
import { BASE_UNITS_PER } from "~/lib/product-name";
import { isMeasuredUnit, type ReconciliationUnit } from "~/lib/reconciliation";
import type { Amount, InsightItem } from "./types";

/** A saved line, as `receipt_items` and its product hold it. */
export interface SavedLine {
	/** What the receipt prints. */
	rawName: string;
	productName: string;
	subcategoryId: string;
	isFood: boolean;
	/** Null on a line saved before units were kept. */
	unit: ReconciliationUnit | null;
	quantity: number;
	/** Null when the receipt gives no amount, and `quantity` is a stand-in. */
	quantityPrinted: number | null;
	packSize: string | null;
	unitPriceCents: number;
	totalPriceCents: number;
	grossPriceCents: number | null;
	discountCents: number | null;
}

/** Weights are kept in milligrams; no card is that precise. */
const IN_CARDS: Record<
	keyof typeof BASE_UNITS_PER,
	{ unit: Amount["unit"]; per: number }
> = {
	kg: { unit: "g", per: BASE_UNITS_PER.kg / 1000 },
	l: { unit: "ml", per: BASE_UNITS_PER.l / 1000 },
	piece: { unit: "piece", per: BASE_UNITS_PER.piece },
};

/** The line with a pack's own size not mistaken for an amount weighed. */
const soldAs = (line: SavedLine) =>
	asPacksSold({
		rawName: line.rawName,
		unit: line.unit ?? "pieces",
		quantity: line.quantity,
		// What is saved of a line with a discount is the price after it.
		unitPriceCents: line.discountCents ? null : line.unitPriceCents,
		grossPriceCents: line.grossPriceCents ?? line.totalPriceCents,
	});

/** What a line says about the price on the shelf. */
export interface ShelfPrice {
	/** What the line cost before any offer or card discount. */
	fullCents: number;
	/** The price per kg or litre it prints, for what is sold loose. */
	printedRate: number | null;
	/** Whether its size is what is left without the water. */
	isDrained: boolean;
}

export function readShelfPrice(line: SavedLine): ShelfPrice {
	const { unit, quantity, unitPriceCents, grossPriceCents } = soldAs(line);
	// A misread price, or one left behind by an edit, doesn't come to the total.
	const fits =
		unitPriceCents !== null &&
		Math.abs(unitPriceCents * (quantity ?? 1) - grossPriceCents) < 1;
	return {
		fullCents: grossPriceCents,
		printedRate: isMeasuredUnit(unit) && fits ? unitPriceCents : null,
		isDrained: packSizeFrom(line.rawName, line.packSize)?.drained ?? false,
	};
}

export function readItem(line: SavedLine): InsightItem {
	const { rawName, totalPriceCents, discountCents } = line;
	const size = packSizeFrom(rawName, line.packSize);
	const sold = soldAs(line);
	const quantity = sold.quantity ?? 1;
	const isMeasured = isMeasuredUnit(sold.unit);
	// A pack whose weight is only on its own label is saved as exactly 1 kg,
	// which nothing off a scale ever is. A name with a size in it still tells.
	const isUnweighed = isMeasured
		? line.quantityPrinted === null || quantity === 1
		: size === null && /\bKG\b/i.test(rawName);
	const isPack = !isMeasured || (isUnweighed && size !== null);

	const read = isPack
		? amountOf({ unit: "pieces", quantity: isMeasured ? 1 : quantity }, size)
		: isUnweighed
			? null
			: amountOf({ unit: sold.unit, quantity }, null);
	// One misread size would outweigh a whole month, so it counts as unknown.
	const isMisread =
		line.isFood &&
		read !== null &&
		isTooMuch(read, isPack ? size : null, sold.grossPriceCents);
	const bought = isMisread ? null : read;
	const shown = bought && IN_CARDS[bought.per];
	return {
		name: line.productName,
		printed: rawName,
		subcategoryId: line.subcategoryId,
		isFood: line.isFood,
		packs: isMeasured ? 1 : Math.max(1, Math.round(quantity)),
		cents: totalPriceCents,
		amount:
			bought && shown
				? {
						unit: shown.unit,
						value: Math.round(bought.totalInBaseUnit / shown.per),
					}
				: null,
		isLoose: !isPack,
		isUnweighed: isUnweighed && !(isPack && size !== null),
		isOffer: (discountCents ?? 0) > 0,
	};
}
