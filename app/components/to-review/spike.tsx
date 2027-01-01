import type { FoodGroup } from "~/lib/foods";
import { FOOD_GROUP_COLOR } from "~/lib/foods";

const MAX_SHEETS = 16;
/** The first ones lie flat, so the pile is told apart from a drawing of steps. */
const SHIFT = [-4, 5, 0, -7, 3, 7, -2];
const TILT = [2, -2, 1, 3, -3, 0, 2];
const HUES: FoodGroup[] = [
	"meat",
	"fruit",
	"dairy",
	"bread",
	"drinks",
	"snacks",
];

/**
 * The spike a shop keeps its paid bills on, with a sheet for every receipt of
 * the month. Empty for someone who has none yet.
 */
export function Spike({ receipts }: { receipts: number }) {
	const sheets = Math.min(receipts, MAX_SHEETS);
	const step = sheets > 10 ? 6 : 8;
	const foot = sheets > 0 ? 128 - (sheets - 1) * step - 9 : 132;
	const tip = Math.min(112 - sheets * step, 100);
	return (
		<svg
			viewBox="0 0 200 150"
			aria-hidden="true"
			className={`mx-auto mb-3 block w-55 overflow-visible drop-shadow-[0_6px_8px_var(--paper-shadow)] ${sheets === 0 ? "-mt-16" : ""}`}
		>
			<ellipse cx="100" cy="138" rx="58" ry="9" fill="var(--draw-wall-3)" />
			<ellipse cx="100" cy="134" rx="58" ry="9" fill="var(--draw-wall-4)" />
			{Array.from({ length: sheets }, (_, index) => {
				const y = 128 - index * step;
				const left = 56 + SHIFT[index % SHIFT.length];
				const right = left + 88;
				const tilt = TILT[index % TILT.length];
				const [low, high] = [y + tilt, y - tilt];
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: sheets of a drawing, never reordered
					<g key={index}>
						<path
							d={`M${left} ${low}Q100 ${y - 5} ${right} ${high}L${right - 2} ${high - 5}Q100 ${y - 11} ${left + 3} ${low - 5}Z`}
							fill={index % 2 ? "var(--sheet-turned)" : "var(--sheet)"}
						/>
						<path
							d={`M${left} ${low}Q${left + 5} ${low - 1.2} ${left + 14} ${low - 2.2}L${left + 15} ${low - 7}Q${left + 9} ${low - 6} ${left + 3} ${low - 5}Z`}
							fill={FOOD_GROUP_COLOR[HUES[index % HUES.length]]}
						/>
					</g>
				);
			})}
			<path
				d={`M98.5 ${foot}L99.4 ${tip - 6}Q100 ${tip - 12} 100.6 ${tip - 6}L101.5 ${foot}Z`}
				fill="var(--draw-wall-2)"
			/>
		</svg>
	);
}
