import { SheetLink } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { GoLine } from "~/components/line-icons";
import { vars } from "~/lib/css-vars";
import { describeCount } from "~/lib/format";
import {
	type Comparison,
	isClear,
	MAX_GOODS,
	type Stall,
	stallsOf,
} from "~/lib/prices/compare";
import { goodText } from "~/lib/prices/compare-words";
import { sheetId } from "~/lib/prices/sheets";
import type { PriceBook } from "~/lib/prices/types";

/** Where things cost less: a stall for every store that is the cheapest. */
export function Market({
	book,
	comparisons,
}: {
	book: PriceBook;
	comparisons: Comparison[];
}) {
	if (comparisons.length === 0) return <NothingToCompare />;
	const stalls = stallsOf(book, comparisons);
	const even = comparisons.filter((one) => !isClear(one));
	return (
		<section className="market" aria-labelledby="market-title">
			<Heading text="Against the next cheapest store" />
			{stalls.length > 0 && (
				<ul className="stalls">
					{stalls.map((stall) => (
						<StallOf key={stall.store} stall={stall} book={book} />
					))}
				</ul>
			)}
			{even.length > 0 && <Even list={even} />}
		</section>
	);
}

const Heading = ({ text }: { text: string }) => (
	<div className="px-1">
		<h2 id="market-title" className="font-semibold text-ink text-lg leading-6">
			Where it costs less
		</h2>
		<p className="text-pretty text-sm leading-4.5">{text}</p>
	</div>
);

function StallOf({
	stall: { store, goods },
	book: { stores, today },
}: {
	stall: Stall;
	book: PriceBook;
}) {
	const rank = stores.findIndex(({ name }) => name === store);
	const inFront = goods
		.slice(0, MAX_GOODS)
		.map((good) => ({ thing: good.thing, text: goodText(good, today) }));
	const isLate = inFront.some(({ text }) => text.month !== "");
	return (
		<li
			className="stall"
			data-rank={rank % 6}
			style={vars({ "--goods": inFront.length })}
		>
			<SheetLink
				sheet={sheetId({ kind: "store", store })}
				aria-label={`Cheapest at ${store}, ${describeCount(goods.length, "product")}`}
				className="stall-sign"
			>
				<span className="min-w-0 text-balance">{store}</span>
				<GoLine className="mb-1 size-3 shrink-0 opacity-55" />
			</SheetLink>
			<div aria-hidden className="stall-awning" />
			<div className="stall-goods">
				{inFront.map(({ thing, text }, index) => (
					<SheetLink
						// biome-ignore lint/suspicious/noArrayIndexKey: two packs of one product can both be here, and they never reorder
						key={index}
						sheet={sheetId({ kind: "thing", key: thing.key })}
						aria-label={text.says}
						className="price-good"
					>
						<span className="price-sticker">{text.less}</span>
						<span className="price-stand" style={vars({ "--foot": 0.06 })}>
							<FoodPicture name={thing.picture} />
						</span>
						<span className="price-label">
							{text.name}
							<span>
								<b>
									{text.price}
									{text.unit && (
										<small className="font-normal font-sans text-sm tracking-normal">
											{text.unit}
										</small>
									)}
								</b>
								{/* On all of them, or their prices would be at two heights. */}
								{isLate && (
									<small className="block h-4 font-normal text-base-content text-sm leading-4">
										{text.month}
									</small>
								)}
							</span>
						</span>
					</SheetLink>
				))}
			</div>
		</li>
	);
}

/** How many pictures fit a phone's width. CSS shows more where there is room. */
const FEW = 8;
const MANY = 20;

/** What costs about the same everywhere. */
function Even({ list }: { list: Comparison[] }) {
	const shown = list.slice(0, MANY);
	return (
		<SheetLink
			sheet={sheetId({ kind: "even" })}
			className="press-ink mt-2 block rounded-key px-1 py-2 text-ink"
		>
			<span className="flex items-center gap-2 font-medium">
				No clear winner
				<b className="printed flex-1">{list.length}</b>
				<GoLine className="size-3 shrink-0 opacity-55" />
			</span>
			<span aria-hidden className="mt-2 flex gap-2 wide:gap-4">
				{shown.map(({ thing: { picture } }, index) => (
					<FoodPicture
						// biome-ignore lint/suspicious/noArrayIndexKey: the same picture can be there twice, and they never reorder
						key={index}
						name={picture}
						className={`size-6 shrink-0 ${index < FEW ? "" : "max-desk:hidden"}`}
					/>
				))}
			</span>
		</SheetLink>
	);
}

/** Two stalls waiting for the first thing bought in both. */
const NothingToCompare = () => (
	<section className="market" aria-labelledby="market-title">
		<Heading text="Buy the same thing in two stores and it shows up here." />
		<div aria-hidden className="stalls pt-6 pb-3">
			{["0", "1"].map((rank) => (
				<div
					key={rank}
					className="stall"
					data-rank={rank}
					style={vars({ "--goods": 1 })}
				>
					<span />
					<div className="stall-awning" />
					<div className="stall-goods">
						<div className="price-good">
							<span
								className="price-stand opacity-50 grayscale"
								style={vars({ "--foot": 0.06 })}
							>
								<FoodPicture name="tomato" />
							</span>
							<span className="price-label">
								<b>?</b>
							</span>
						</div>
					</div>
				</div>
			))}
		</div>
	</section>
);
