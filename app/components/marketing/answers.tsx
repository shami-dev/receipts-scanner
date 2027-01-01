import type { ReactNode } from "react";
import { FoodPicture } from "~/components/food-picture";
import { Barcode } from "~/components/site/barcode";
import type { FoodGroup, FoodPicture as FoodPictureName } from "~/lib/foods";

/** A made-up month, in percent: each picture is as wide as its share. */
const SHARES: readonly {
	percent: number;
	picture: FoodPictureName;
	group: FoodGroup;
}[] = [
	{ percent: 27, picture: "salmon", group: "meat" },
	{ percent: 20, picture: "cheese", group: "dairy" },
	{ percent: 18, picture: "broccoli", group: "fruit" },
	{ percent: 14, picture: "bread", group: "bread" },
	{ percent: 9, picture: "juice", group: "drinks" },
	{ percent: 7, picture: "cookie", group: "snacks" },
	{ percent: 5, picture: "soap", group: "household" },
];

const PRICES = [
	{ month: "Apr", price: "€4.99" },
	{ month: "Aug", price: "€5.49" },
	{ month: "Dec", price: "€5.99" },
];

const STORES = [
	{ store: "Larkmoor", price: "€5.79" },
	{ store: "Pennywren", price: "€5.99" },
	{ store: "Dunmere", price: "€6.19" },
];

/**
 * What the app answers, on papers that come out of the scanner's bar. On a
 * phone they are one long receipt.
 */
export function Answers() {
	return (
		<div className="home-answers">
			<Answer question="Where does it go?" fact="Meat and fish takes 27%">
				<div className="home-shares">
					{SHARES.map(({ percent, picture, group }) => (
						<div key={group} style={{ flexGrow: percent }}>
							<FoodPicture name={picture} />
							<Barcode count={Math.round(percent / 2.2)} group={group} />
							<b>{percent > 17 && `${percent}%`}</b>
						</div>
					))}
				</div>
			</Answer>
			<Answer question="What’s gone up?" fact="Olive oil is up 20%">
				<div className="home-stairs">
					{PRICES.map(({ month, price }) => (
						<div key={month}>
							<FoodPicture name="oil" />
							<p>
								<b>{price}</b>
								{month}
							</p>
						</div>
					))}
				</div>
			</Answer>
			<Answer
				question="Where is it cheaper?"
				fact="€0.20 less at Larkmoor"
				isOutside
			>
				<div className="street home-stores">
					{STORES.map(({ store, price }) => (
						<div key={store} className="house">
							<p>{price}</p>
							<div />
						</div>
					))}
					<FoodPicture name="oil" />
				</div>
				<div className="home-addresses">
					{STORES.map(({ store }) => (
						<span key={store}>{store}</span>
					))}
				</div>
			</Answer>
		</div>
	);
}

function Answer({
	question,
	fact,
	isOutside = false,
	children,
}: {
	question: string;
	fact: string;
	/** In the open air: on the colour of the sky. */
	isOutside?: boolean;
	/** A drawing of the fact, which is said in words. */
	children: ReactNode;
}) {
	return (
		<article data-outside={isOutside || undefined}>
			<div>
				<h2>{question}</h2>
				<p>{fact}</p>
				<div aria-hidden>{children}</div>
			</div>
		</article>
	);
}
