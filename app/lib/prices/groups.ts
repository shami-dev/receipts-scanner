import { FOOD_GROUP_COLOR, FOOD_GROUPS, type FoodGroup } from "~/lib/foods";
import { groupBy } from "~/lib/insights/amounts";
import type { PriceBook, Thing } from "~/lib/prices/types";

/** A food group of the price list, with everything in it by name. */
export interface PriceGroup {
	id: FoodGroup;
	name: string;
	color: string;
	things: Thing[];
}

/** The biggest first. */
export const groupsOf = ({ things }: PriceBook): PriceGroup[] =>
	[...groupBy(things, ({ group }) => group)]
		.map(([id, own]) => ({
			id,
			name: FOOD_GROUPS[id],
			color: FOOD_GROUP_COLOR[id],
			things: own,
		}))
		.sort((a, b) => b.things.length - a.things.length);
