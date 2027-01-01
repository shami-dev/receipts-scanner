import { useEffect, useRef, useState } from "react";
import { FoodPicture } from "~/components/food-picture";
import {
	FOOD_GROUP_COLOR,
	type FoodGroup,
	type FoodPicture as FoodPictureName,
} from "~/lib/foods";

type ScannedItem = {
	/** As the receipt has it. */
	printed: string;
	paid: string;
	name: string;
	picture: FoodPictureName;
	group: FoodGroup;
};

const ITEMS: readonly ScannedItem[] = (
	[
		["SALMAO FIL", "8,99", "Salmon fillets", "salmon", "meat"],
		["TOMATE KG", "1,45", "Tomatoes", "tomato", "fruit"],
		["QJO FLAM", "3,29", "Cheese", "cheese", "dairy"],
		["ABACATE UN", "1,05", "Avocado", "avocado", "fruit"],
		["CHOC 70 PC", "1,79", "Dark chocolate", "chocolate", "snacks"],
		["AZEITE VIRG", "5,99", "Olive oil", "oil", "bread"],
		["BANANA KG", "1,12", "Bananas", "banana", "fruit"],
		["OVO M 12UN", "2,89", "Eggs", "egg", "dairy"],
		["CAFE GRAO", "7,49", "Coffee beans", "coffee", "drinks"],
		["BROCOLOS", "1,59", "Broccoli", "broccoli", "fruit"],
		["LEITE MG 1L", "0,94", "Milk", "milk", "dairy"],
		["PAO TRIGO", "2,49", "Bread", "bread", "bread"],
		["AGUA 1,5L", "0,69", "Water", "water", "drinks"],
		["CROIS MANT", "0,85", "Croissant", "croissant", "bread"],
	] as const satisfies readonly (readonly [
		string,
		string,
		string,
		FoodPictureName,
		FoodGroup,
	])[]
).map(([printed, paid, name, picture, group]) => ({
	printed,
	paid,
	name,
	picture,
	group,
}));

/** Laid out three times, so there is always more on either side. */
const ROW = [1, 2, 3].flatMap((copy) =>
	ITEMS.map((item) => ({ ...item, key: `${copy} ${item.printed}` })),
);

const COUNT = ITEMS.length;
const STEP_MS = 2400;
/** A little longer than the belt takes for a step (`.home-track`). */
const SETTLED_MS = 1300;

/**
 * One belt of items seen three ways: as printed before the scanner, as
 * groceries after it, and a look inside where one turns into the other.
 *
 * It moves on by itself, one item at a time, only while it is on the screen.
 * The button stops it, and who asked for less motion finds it stopped.
 */
export function Scanner() {
	const ref = useRef<HTMLDivElement>(null);
	const [isOn, setIsOn] = useState(true);
	const [isInView, setIsInView] = useState(false);
	// Which item is under the light, and whether it got there by the jump back.
	const [{ step, isJump }, setPlace] = useState({ step: COUNT, isJump: false });

	useEffect(() => {
		const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
		const follow = () => setIsOn(!calm.matches);
		follow();
		calm.addEventListener("change", follow);
		return () => calm.removeEventListener("change", follow);
	}, []);

	useEffect(() => {
		if (!ref.current) return;
		const observer = new IntersectionObserver((entries) => {
			setIsInView(entries.at(-1)?.isIntersecting ?? false);
		});
		observer.observe(ref.current);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		if (!isOn || !isInView) return;
		const beat = window.setInterval(() => {
			if (document.hidden) return;
			setPlace((place) => ({ step: place.step + 1, isJump: false }));
		}, STEP_MS);
		return () => window.clearInterval(beat);
	}, [isOn, isInView]);

	// After a whole copy has passed it jumps back by one, which looks the same.
	useEffect(() => {
		if (step < COUNT * 2) return;
		const jump = window.setTimeout(
			() => setPlace({ step: step - COUNT, isJump: true }),
			SETTLED_MS,
		);
		return () => window.clearTimeout(jump);
	}, [step]);

	// Everything moves to the right, so the items are counted from the end.
	const middle = ROW.length - step;
	const item = ITEMS[middle % COUNT];
	const track = {
		"data-jump": isJump || undefined,
		className: "home-track",
		style: { translate: `calc(var(--seg) * ${-(middle + 0.5)}) 0` },
	};

	return (
		<div ref={ref} className="home-scanner">
			<div aria-hidden className="home-before">
				<div {...track}>
					{ROW.map(({ key, printed, paid }) => (
						<p key={key} className="home-tape">
							{printed}
							<b>{paid}</b>
						</p>
					))}
				</div>
			</div>
			<div aria-hidden className="home-after">
				<div {...track}>
					{ROW.map(({ key, picture, group }) => (
						<div key={key} className="home-thing">
							<FoodPicture name={picture} />
							<i style={{ background: FOOD_GROUP_COLOR[group] }} />
						</div>
					))}
				</div>
			</div>
			<button
				type="button"
				aria-label={isOn ? "Pause the scanner" : "Start the scanner"}
				onClick={() => setIsOn(!isOn)}
				className="home-gate cursor-pointer"
			>
				<span aria-hidden data-on={isOn || undefined} className="home-lamp">
					<i />
					<svg aria-hidden="true" viewBox="0 0 24 24" className="size-4">
						{isOn ? (
							<path
								d="M8 5v14M16 5v14"
								stroke="currentColor"
								strokeWidth="4"
								strokeLinecap="round"
							/>
						) : (
							<path d="M7 4l13 8-13 8z" fill="currentColor" />
						)}
					</svg>
				</span>
				<span aria-hidden className="home-screen">
					{item?.name}
					<b>{`€${item?.paid.replace(",", ".")}`}</b>
				</span>
				<span aria-hidden className="home-inside">
					<span className="home-xray">
						<span {...track}>
							{ROW.map(({ key, picture }) => (
								<span key={key} className="home-thing">
									<FoodPicture name={picture} />
								</span>
							))}
						</span>
					</span>
					<i data-on={isOn || undefined} className="home-beam" />
				</span>
			</button>
			<i className="metal-bar home-scanner-bar" />
			<p className="sr-only">
				A scanner reads printed text such as SALMAO FIL 8,99 and turns it into
				groceries with a name and a price.
			</p>
		</div>
	);
}
