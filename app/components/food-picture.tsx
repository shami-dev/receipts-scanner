import type { SVGProps } from "react";
import foods from "~/assets/pictures/foods.svg?no-inline";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";

/**
 * One of our food drawings, by name (`lib/foods.ts`). All of them are in one
 * file, so a page with forty of them loads it once.
 *
 * As wide as its box unless a class says otherwise. It never carries meaning on
 * its own, so it is hidden from screen readers.
 */
export function FoodPicture({
	name,
	...props
}: { name: FoodPictureName } & Omit<SVGProps<SVGSVGElement>, "name">) {
	const [width, height] = SHAPES[name] ?? [40, 40];
	return (
		<svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" {...props}>
			<use href={`${foods}#${name}`} />
		</svg>
	);
}

/** The drawings that aren't square, by width and height. */
const SHAPES: Partial<Record<FoodPictureName, [number, number]>> = {
	hen: [90, 92],
	cow: [124, 94],
	redfish: [76, 41],
	whitefish: [76, 41],
	peanut: [15.5, 29],
	almond: [18, 29],
	walnut: [28, 28],
	cashew: [28, 30],
	pistachio: [21, 29],
};
