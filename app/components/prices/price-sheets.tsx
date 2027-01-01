import { Link } from "react-router";
import { useOpenSheet } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { GoLine } from "~/components/line-icons";
import { Answer } from "~/components/prices/answer";
import { PricePlot } from "~/components/prices/price-plot";
import { SheetRow } from "~/components/prices/rows";
import { BottomSheet } from "~/components/ui/bottom-sheet";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";
import { describeCount } from "~/lib/format";
import { answerFor } from "~/lib/prices/answer";
import { boughtTexts, latestRow, packSize } from "~/lib/prices/answer-words";
import { type Comparison, compareStores, isClear } from "~/lib/prices/compare";
import { comparedRow } from "~/lib/prices/compare-words";
import type { Hit } from "~/lib/prices/find";
import { groupsOf } from "~/lib/prices/groups";
import { priceLines } from "~/lib/prices/price-line";
import { type PriceSheet, readSheet, sheetId } from "~/lib/prices/sheets";
import type { PriceBook, Thing } from "~/lib/prices/types";
import { productReceiptHref } from "~/lib/receipts-link";

/**
 * Whatever is open over Prices or the price search, down to the receipts. All
 * of it comes from the price book, so it opens without the server.
 */
export function PriceSheets({
	book,
	hit,
}: {
	book: PriceBook;
	/** What the search has open: only what it found is behind its answer. */
	hit?: Hit | null;
}) {
	const { sheet: id, close, back } = useOpenSheet();
	const sheet = readSheet(id);
	const content = id && sheet && contentOf(sheet, book, hit ?? null);
	if (!content) return null;
	const { title, note, picture, children } = content;
	return (
		<BottomSheet
			view={id}
			title={title}
			note={note}
			picture={picture && <FoodPicture name={picture} className="size-10" />}
			onClose={close}
			onBack={back}
		>
			{children}
		</BottomSheet>
	);
}

interface SheetContent {
	title: string;
	note?: string;
	picture?: FoodPictureName;
	children: React.ReactNode;
}

/** Null for an address that names nothing there is, or is another's. */
function contentOf(
	sheet: PriceSheet,
	book: PriceBook,
	hit: Hit | null,
): SheetContent | null {
	const thingAt = (key: string) =>
		book.things.find((thing) => thing.key === key);
	if (sheet.kind === "thing") {
		const thing = thingAt(sheet.key);
		return thing ? thingContent(thing, book, sheet.store) : null;
	}
	if (sheet.kind === "bought") {
		const thing = thingAt(sheet.key);
		if (!thing) return null;
		const found = hit?.thing.key === thing.key ? hit.articles : undefined;
		return boughtContent(thing, book, found, sheet.pack ?? null);
	}
	if (sheet.kind === "group") {
		const group = groupsOf(book).find(({ id }) => id === sheet.group);
		return group
			? {
					title: group.name,
					note: `${describeCount(group.things.length, "product")}, latest price`,
					children: <ThingRows things={group.things} book={book} />,
				}
			: null;
	}
	if (sheet.kind === "rules") {
		return { title: "How prices are compared", children: <Rules /> };
	}
	const compared = compareStores(book);
	if (sheet.kind === "even") {
		return {
			title: "No clear winner",
			note: "The two cheapest stores are less than 10% apart",
			children: (
				<ComparedRows list={compared.filter((one) => !isClear(one))} isEven />
			),
		};
	}
	const here = compared.filter(
		(one) => isClear(one) && one.stores[0].article.store === sheet.store,
	);
	return here.length > 0
		? {
				title: `Cheapest at ${sheet.store}`,
				note: "Against the next cheapest store",
				children: <ComparedRows list={here} />,
			}
		: null;
}

function thingContent(
	thing: Thing,
	book: PriceBook,
	store: string | undefined,
): SheetContent {
	const others = book.things.filter(
		(other) => other.productTypeId === thing.productTypeId && other !== thing,
	);
	return {
		title: thing.name,
		note: "Your prices",
		picture: thing.picture,
		children: (
			<>
				<Answer key={thing.key} book={book} thing={thing} isInSheet />
				{priceLines(thing, book.today, store).map((line) => (
					<PricePlot key={line.key} line={line} />
				))}
				{others.length > 0 && (
					<section className="pt-5">
						<h3 className="font-semibold text-ink">
							Other kinds, not compared
						</h3>
						<ThingRows things={others} book={book} />
					</section>
				)}
			</>
		),
	};
}

const LIST = "divide-y divide-quiet";

const ThingRows = ({ things, book }: { things: Thing[]; book: PriceBook }) => (
	<ul className={LIST}>
		{things.map((thing) => (
			<SheetRow
				key={thing.key}
				sheet={sheetId({ kind: "thing", key: thing.key })}
				picture={thing.picture}
				text={latestRow(book, thing)}
			/>
		))}
	</ul>
);

const ComparedRows = ({
	list,
	isEven = false,
}: {
	list: Comparison[];
	isEven?: boolean;
}) => (
	<ul className={LIST}>
		{list.map((one, index) => (
			<SheetRow
				// biome-ignore lint/suspicious/noArrayIndexKey: two packs of one product can both be here, and they never reorder
				key={index}
				sheet={sheetId({ kind: "thing", key: one.thing.key })}
				picture={one.thing.picture}
				text={comparedRow(one, isEven)}
			/>
		))}
	</ul>
);

/** Every time it was bought, each leading to its receipt. */
function boughtContent(
	thing: Thing,
	book: PriceBook,
	articles: Hit["articles"] | undefined,
	held: string | null,
): SheetContent {
	const answer = answerFor(book, thing, articles);
	const pack = answer.packs.find(({ key }) => key === held);
	return {
		title: thing.name,
		note: pack ? `${packSize(pack)}, what you paid` : "What you paid",
		picture: thing.picture,
		children: (
			<ul className={LIST}>
				{boughtTexts(answer, pack?.key ?? null, book.today).map(
					({ receiptId, day, detail, price }, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: one receipt can have it twice, and the list never reorders
						<li key={index}>
							<Link
								to={productReceiptHref(receiptId, thing.productTypeId)}
								className="press-ink -mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 py-1 text-ink"
							>
								<span className="min-w-0 flex-1 font-medium leading-5">
									{day}
									<small className="wrap-anywhere block font-normal text-base-content text-sm leading-4.5">
										{detail}
									</small>
								</span>
								<span className="printed">{price}</span>
								<GoLine className="-ml-1 size-3 shrink-0 opacity-55" />
							</Link>
						</li>
					),
				)}
			</ul>
		),
	};
}

const RULES: { picture: FoodPictureName; name: string; text: string }[] = [
	{
		picture: "tomato",
		name: "Fresh food",
		text: "By the kilo, only the same kind. Plum tomatoes don’t compete with cherry tomatoes.",
	},
	{
		picture: "coffee",
		name: "Packs",
		text: "Only the same brand and size. Two coffee brands are never compared.",
	},
	{
		picture: "bag",
		name: "Full price",
		text: "Offers and loyalty discounts don’t count.",
	},
	{
		picture: "drumstick",
		name: "No weight on the receipt",
		text: "The price is in the list, but not compared.",
	},
	{
		picture: "cheese",
		name: "Up to a year old",
		text: "Older prices are left out.",
	},
];

const Rules = () => (
	<ul className="grid gap-4 pt-4">
		{RULES.map(({ picture, name, text }) => (
			<li key={name} className="flex gap-3 leading-5.5">
				<FoodPicture name={picture} className="size-9 shrink-0" />
				<span className="min-w-0 flex-1">
					<b className="block font-semibold text-ink">{name}</b>
					{text}
				</span>
			</li>
		))}
	</ul>
);
