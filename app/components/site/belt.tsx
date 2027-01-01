import { FoodPicture } from "~/components/food-picture";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";

/**
 * Groceries on a belt, over the metal bar that the page's papers come out of.
 * `step` moves them on by one.
 */
export function Belt({
	foods,
	step = 0,
}: {
	foods: readonly FoodPictureName[];
	step?: number;
}) {
	return (
		<div aria-hidden className="belt">
			<div style={{ translate: `${step * -58}px 0` }}>
				{foods.map((name) => (
					<FoodPicture key={name} name={name} />
				))}
			</div>
			<i className="metal-bar" />
		</div>
	);
}
