import { FOOD_GROUP_COLOR, type FoodGroup } from "~/lib/foods";

/** How wide the stripes are, over and over. */
const STRIPES = [3, 1, 2, 1, 1, 3, 1, 2, 2, 1, 4, 1];

const GROUPS = [
	"meat",
	"dairy",
	"drinks",
	"fruit",
	"bread",
	"snacks",
	"household",
] as const satisfies readonly FoodGroup[];

/**
 * The barcode at the foot of our papers, in the colours of the food groups, or
 * all in the one of `group`. `filled` prints only the first part of it, from 0
 * to 1, and leaves the rest blank: how far a new password is.
 */
export function Barcode({
	count,
	group,
	filled = 1,
	className = "",
}: {
	count: number;
	group?: FoodGroup;
	filled?: number;
	className?: string;
}) {
	return (
		<span aria-hidden className={`barcode ${className}`}>
			{Array.from({ length: count }, (_, index) => (
				<i
					// biome-ignore lint/suspicious/noArrayIndexKey: stripes of a drawing, always in this order
					key={index}
					style={{
						flexGrow: STRIPES[index % STRIPES.length],
						background:
							index < Math.round(count * filled)
								? FOOD_GROUP_COLOR[group ?? groupAt(index, count)]
								: "var(--role-quiet)",
					}}
				/>
			))}
		</span>
	);
}

/** One group after the other, each as many stripes as the next. */
const groupAt = (index: number, count: number): FoodGroup =>
	GROUPS[Math.floor((index / count) * GROUPS.length)] ?? "other";
