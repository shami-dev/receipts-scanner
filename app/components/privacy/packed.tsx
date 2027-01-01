import bags from "~/assets/pictures/bags.svg?no-inline";
import { Belt } from "~/components/site/belt";
import { vars } from "~/lib/css-vars";

/** The drawings in `bags.svg`, by width and height. */
const BAGS = {
	tall: [34, 52],
	carrier: [42, 54],
	tied: [36, 42],
	long: [26, 60],
	parcel: [52, 28],
	snack: [32, 34],
} as const;

/** Six at a time and never in the same order, enough for a wide screen. */
const ROW = [
	["tall", "tied", "parcel", "carrier", "snack", "long"],
	["tied", "tall", "carrier", "parcel", "snack", "tall"],
	["long", "tied", "carrier", "snack", "parcel", "tall"],
	["tied", "long", "carrier", "snack", "tall", "parcel"],
	["tied", "carrier", "long", "snack", "tall", "tied"],
	["parcel", "carrier", "tall", "snack", "long", "tied"],
] as const satisfies readonly (readonly (keyof typeof BAGS)[])[];

/** Groceries packed in plain paper: nobody sees what is inside. */
export function PackedGroceries() {
	return (
		<Belt>
			{ROW.flat().map((bag, index) => {
				const [width, height] = BAGS[bag];
				return (
					<svg
						// biome-ignore lint/suspicious/noArrayIndexKey: a drawing that never changes, with most bags in it more than once
						key={index}
						viewBox={`0 0 ${width} ${height}`}
						aria-hidden="true"
						className="bag"
						style={vars({ "--w": `${width}px`, "--h": `${height}px` })}
					>
						<use href={`${bags}#${bag}`} />
					</svg>
				);
			})}
		</Belt>
	);
}

/** A photo of a receipt with two numbers taped over. */
export function TapedReceipt() {
	return (
		<div aria-hidden className="taped">
			<div>
				<p>
					<span>Olive oil</span>
					<span>7.49</span>
				</p>
				<p>
					<span>Bananas</span>
					<span>1.32</span>
				</p>
				<p className="font-semibold">
					<span>Total</span>
					<span>8.81</span>
				</p>
				<p>
					<span>Loyalty</span>
					<i />
				</p>
				<p>
					<span>Card</span>
					<i />
				</p>
			</div>
		</div>
	);
}
