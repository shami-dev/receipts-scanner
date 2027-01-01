import { FoodPicture } from "~/components/food-picture";
import { Barcode } from "~/components/site/barcode";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";

type SideReceipt = {
	store: string;
	day: string;
	total: string;
	pictures: readonly FoodPictureName[];
};

/** Made up, like the demo's. The ones nearest the form come last and first. */
const LEFT: readonly SideReceipt[] = [
	{
		store: "Larkmoor Market",
		day: "20 Dec",
		total: "€54.94",
		pictures: [
			"banana",
			"tomato",
			"salmon",
			"cheese",
			"egg",
			"bread",
			"carrot",
			"coffee",
			"avocado",
			"chocolate",
			"pasta",
		],
	},
	{
		store: "Quillmere Bakery",
		day: "27 Dec",
		total: "€8.50",
		pictures: ["bread", "croissant", "juice", "cookie"],
	},
];
const RIGHT: readonly SideReceipt[] = [
	{
		store: "Pennywren",
		day: "26 Dec",
		total: "€9.98",
		pictures: ["water", "lime", "mushroom", "broccoli", "crisps", "butter"],
	},
	{
		store: "Larkmoor Market",
		day: "23 Dec",
		total: "€13.98",
		pictures: [
			"drumstick",
			"carrot",
			"pepper",
			"chocolate",
			"apple",
			"pear",
			"yoghurt",
			"grape",
		],
	},
];

/**
 * Receipts that hang beside the form where there is room for them: one on
 * either side on a tablet, two on a large screen.
 */
export function SideReceipts({ side }: { side: "left" | "right" }) {
	return (side === "left" ? LEFT : RIGHT).map(
		({ store, day, total, pictures }, index) => (
			<div
				key={day}
				aria-hidden
				className={`pass-side ${
					index === (side === "left" ? 1 : 0)
						? "min-[820px]:block"
						: "min-[1400px]:block"
				}`}
			>
				<div className="ticket">
					<span className="font-semibold text-base leading-5">{store}</span>
					<span className="ticket-day">{day}</span>
					<span className="printed mt-2 text-2xl leading-7 tracking-[-0.06em]">
						{total}
					</span>
					<span className="paper-rule my-3" />
					<span className="ticket-basket">
						{pictures.map((name) => (
							<FoodPicture key={name} name={name} />
						))}
					</span>
					<Barcode count={30} />
				</div>
			</div>
		),
	);
}
