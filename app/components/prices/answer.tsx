import { useState } from "react";
import { SheetLink, useOpenSheet } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { PinLine } from "~/components/line-icons";
import { PriceHere } from "~/components/prices/price-here";
import { Roll } from "~/components/prices/rows";
import { useIsDemo } from "~/hooks/use-is-demo";
import { vars } from "~/lib/css-vars";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";
import { type Answer as AnswerOf, answerFor } from "~/lib/prices/answer";
import {
	type OfferText,
	packText,
	priceRange,
	receiptCount,
	type StoreText,
	storesTitle,
	storeTexts,
	whereText,
} from "~/lib/prices/answer-words";
import { unbroken } from "~/lib/prices/rates";
import { readSheet, sheetId } from "~/lib/prices/sheets";
import type { Article, PriceBook, Thing } from "~/lib/prices/types";

/** More sizes than this scroll sideways. */
const MANY_PACKS = 4;

/**
 * What one product costs, in which size and where, and whether the price in
 * front of you is a good one. Give it a `key`: what is typed into it belongs to
 * one product.
 */
export function Answer({
	book,
	thing,
	articles,
	isInSheet = false,
}: {
	book: PriceBook;
	thing: Thing;
	/** The ones a search found, or all of it. */
	articles?: readonly Article[];
	/** Under a heading with its name and picture already. */
	isInSheet?: boolean;
}) {
	const { sheet } = useOpenSheet();
	// Back from one of its receipts, its pack is still the one that was held.
	const [held, setHeld] = useState(() => heldIn(sheet, thing));
	const answer = answerFor(book, thing, articles);
	const pack = answer.packs.find(({ key }) => key === held);
	const key = pack?.key ?? null;
	const stores = storeTexts(answer, key, book.today);
	const hasShelf = answer.packs.length > 1;
	return (
		<article className={isInSheet ? "answer price-sheet" : "answer"}>
			<div>
				<div className="price-window">
					<Headline
						answer={answer}
						isNamed={!isInSheet}
						isPictured={!isInSheet && !hasShelf}
					/>
				</div>
				<Roll label="Stores">
					<header className="flex min-h-6 items-center justify-between gap-2 pb-1">
						<h3 className="font-semibold text-ink">
							{storesTitle(
								answer,
								pack,
								stores.filter(({ isFaded }) => !isFaded).length,
							)}
						</h3>
						{pack && (
							<button
								type="button"
								onClick={() => setHeld(null)}
								className="-my-3 -mr-2 min-h-11 shrink-0 cursor-pointer rounded-key px-2 font-semibold text-ink underline underline-offset-3 focus-visible:outline-3 focus-visible:outline-ink"
							>
								All sizes
							</button>
						)}
					</header>
					<ul>
						{stores.map((store) => (
							<StoreRow key={store.store} store={store} />
						))}
					</ul>
				</Roll>
			</div>
			<div>
				{hasShelf && (
					<Shelf
						answer={answer}
						picture={thing.picture}
						held={key}
						onHold={setHeld}
					/>
				)}
				<PriceHere answer={answer} held={pack} today={book.today} />
				<Proof
					count={receiptCount(answer, key)}
					sheet={sheetId({
						kind: "bought",
						key: thing.key,
						pack: key ?? undefined,
					})}
				/>
			</div>
		</article>
	);
}

function heldIn(openSheet: string | null, { key }: Thing): string | null {
	const sheet = readSheet(openSheet);
	return sheet?.kind === "bought" && sheet.key === key
		? (sheet.pack ?? null)
		: null;
}

/** What it costs and where, in two lines. */
function Headline({
	answer,
	isNamed,
	isPictured,
}: {
	answer: AnswerOf;
	isNamed: boolean;
	isPictured: boolean;
}) {
	const { thing } = answer;
	const { range, unit } = priceRange(answer);
	const where = whereText(answer);
	return (
		<div
			data-pictured={isPictured || undefined}
			className="flex items-center gap-3 px-4 pt-4 pb-3"
		>
			{isPictured && (
				<FoodPicture name={thing.picture} className="-ml-1 w-19 shrink-0" />
			)}
			<div className="min-w-0 flex-1">
				{isNamed && (
					<h2 className="wrap-anywhere font-semibold text-ink text-lg leading-6">
						{thing.name}
					</h2>
				)}
				<p className="price-range">
					<b>{range}</b> {unit}
				</p>
				<p className="wrap-anywhere mt-1 text-balance leading-5.5">
					{where.before}
					{where.store && (
						<>
							{" "}
							<b className="font-semibold text-ink">{unbroken(where.store)}</b>
						</>
					)}
					{where.after}
				</p>
			</div>
		</div>
	);
}

/**
 * One of each pack on a shelf. Taking one in hand fades the prices of the
 * others. They stay, because on a phone they are above it: without them it
 * would move away from under the finger.
 */
function Shelf({
	answer: { packs },
	picture,
	held,
	onHold,
}: {
	answer: AnswerOf;
	picture: FoodPictureName;
	held: string | null;
	onHold: (key: string | null) => void;
}) {
	return (
		<div
			className="price-shelf"
			data-many={packs.length > MANY_PACKS || undefined}
		>
			{packs.map((pack) => {
				const { key, size, price, rate, says } = packText(pack);
				const isHeld = key === held;
				return (
					<button
						key={key}
						type="button"
						aria-pressed={isHeld}
						aria-label={says}
						data-faded={(held !== null && !isHeld) || undefined}
						onClick={() => onHold(isHeld ? null : key)}
						className="price-pack cursor-pointer"
					>
						<span
							className="price-stand"
							style={vars({
								"--height": pack.height,
								"--foot": footOf(picture),
							})}
						>
							<FoodPicture name={picture} />
						</span>
						<span className="price-label">
							{size}
							<b>{price.replace("–", "–\u200b")}</b>
							<span className="price-rate" data-best={pack.isBest || undefined}>
								{rate}
							</span>
						</span>
					</button>
				);
			})}
		</div>
	);
}

/**
 * How far above the foot of its box a drawing ends, so that it stands on the
 * shelf and doesn't float over it. Most leave a twentieth.
 */
const FOOT: Partial<Record<FoodPictureName, number>> = {
	croissant: 0.255,
	butter: 0.2,
	tin: 0.2,
	sausage: 0.198,
	peas: 0.167,
	melon: 0.15,
	brazilnut: 0.15,
	potato: 0.121,
	mango: 0.115,
	banana: 0.1,
	bread: 0.1,
	chestnut: 0.1,
	hazelnut: 0.1,
	kiwi: 0.1,
	roll: 0.1,
	tray: 0.1,
	plumtomato: 0,
	pecan: 0,
};
const footOf = (picture: FoodPictureName): number => FOOT[picture] ?? 0.06;

function StoreRow({
	store: { store, rank, place, address, offers, isFaded },
}: {
	store: StoreText;
}) {
	// The demo's stores are made up, and no map has them.
	const isDemo = useIsDemo();
	return (
		<li className="price-store" data-faded={isFaded || undefined}>
			<span aria-hidden className="price-booth" data-rank={rank % 6} />
			<p className="min-w-0 wrap-anywhere font-semibold text-ink leading-5">
				{store}
				<small className="block font-normal text-base-content text-sm leading-4.5">
					{place}
				</small>
			</p>
			{isDemo ? (
				<span />
			) : (
				<a
					href={mapHref(store, address)}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={`Show ${store} on a map`}
					className="press-ink -mr-2 grid size-11 place-items-center rounded-key text-primary-ink"
				>
					<PinLine className="size-5" />
				</a>
			)}
			{offers.map((offer, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: two brands can read the same, and they never reorder
				<OfferRow key={index} offer={offer} />
			))}
		</li>
	);
}

const OfferRow = ({
	offer: { size, printed, day, rate, price, isBest, isFaded },
}: {
	offer: OfferText;
}) => (
	<div className="price-offer" data-faded={isFaded || undefined}>
		<span className="min-w-0">
			{isFaded && <span className="sr-only">Other size: </span>}
			{size}
			{day && <small className="ml-2 text-base-content text-sm">{day}</small>}
		</span>
		<span className="price-rate" data-best={isBest || undefined}>
			{rate}
		</span>
		<strong>{price}</strong>
		{printed && (
			<small className="wrap-anywhere col-span-full font-mono text-base-content text-sm leading-4.5 tracking-tight">
				{printed}
			</small>
		)}
	</div>
);

/** A search for the store and its address: no place has to be known for it. */
const mapHref = (store: string, address: string | null): string =>
	`https://www.google.com/maps/search/?${new URLSearchParams({
		api: "1",
		query: address ? `${store}, ${address}` : store,
	})}`;

const Proof = ({ count, sheet }: { count: number; sheet: string }) => (
	<SheetLink
		sheet={sheet}
		className="price-proof focus-ring flex min-h-12 items-center justify-center rounded-key border border-rule/55 bg-card px-4 font-semibold text-ink hover:border-rule"
	>
		{count === 1 ? "Show the receipt" : `Show ${count} receipts`}
	</SheetLink>
);
