import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { FoodPicture } from "~/components/food-picture";
import { BackLine, GoLine, ReceiptLine } from "~/components/line-icons";
import { PaperWaiting } from "~/components/prices/all-prices";
import { Answer } from "~/components/prices/answer";
import { GroupRows, Roll, RowContent } from "~/components/prices/rows";
import type { Find } from "~/components/prices/use-find";
import { describeCount } from "~/lib/format";
import { answerFor } from "~/lib/prices/answer";
import { foundRow, priceRange } from "~/lib/prices/answer-words";
import type { Hit } from "~/lib/prices/find";
import { type FindView, MAX_LISTED } from "~/lib/prices/find-view";
import { groupsOf } from "~/lib/prices/groups";
import type { PriceBook, PriceStore, Thing } from "~/lib/prices/types";
import { storeListHref } from "~/lib/receipts-link";

/**
 * What the search says, under its box. On a phone that is the answer itself as
 * soon as there is only one; from `desk` it is the list, and the answer stands
 * beside it (`FoundAnswer`).
 */
export const FindResults = (props: FindProps) => (
	<>
		<output className="sr-only">{statusOf(props)}</output>
		<Results {...props} />
	</>
);

interface FindProps {
	view: FindView;
	book: PriceBook;
	find: Find;
	isBeside: boolean;
}

function statusOf({ view, book, isBeside }: FindProps): string {
	if (view.kind === "ideas") return "";
	if (view.kind === "nothing") return "Not on your receipts";
	const { picked, count } = view;
	if (!picked || isBeside) return describeCount(count, "result");
	const { thing, articles } = picked;
	const { range, unit } = priceRange(answerFor(book, thing, articles));
	return `${thing.name}, ${range} ${unit}`;
}

const rowId = (key: string): string => `found-${key}`;

/**
 * Picking a result takes the list away, and going back the button. By keyboard
 * the focus goes on from what came in their place.
 */
function useKeptFocus(pickedKey: string | null) {
	const backRef = useRef<HTMLButtonElement>(null);
	const isByKeys = useRef(false);
	const before = useRef(pickedKey);
	useEffect(() => {
		const was = before.current;
		before.current = pickedKey;
		if (was === pickedKey || !isByKeys.current) return;
		isByKeys.current = false;
		const next = was ? document.getElementById(rowId(was)) : backRef.current;
		next?.focus({ preventScroll: true });
	}, [pickedKey]);
	return {
		backRef,
		/** A click that no finger or mouse made. */
		note: ({ detail }: React.MouseEvent) => {
			isByKeys.current = detail === 0;
		},
	};
}

function Results({ view, book, find, isBeside }: FindProps) {
	const isPicked = view.kind === "found" && view.backTo !== null;
	const { backRef, note } = useKeptFocus(
		isPicked ? (view.picked?.thing.key ?? null) : null,
	);
	if (view.kind === "ideas") {
		const { title, things } = view.ideas;
		return (
			<section>
				<h2 className="mx-1 mt-4 mb-2 font-medium">{title}</h2>
				<Chips things={things} onPick={find.look} />
			</section>
		);
	}
	if (view.kind === "nothing") {
		return <NothingFound near={view.near} book={book} onPick={find.look} />;
	}
	const { picked, list, backTo, count, unprinted, stores } = view;
	return (
		<>
			{backTo !== null && (
				<button
					ref={backRef}
					type="button"
					onClick={(event) => {
						note(event);
						find.unpick();
					}}
					className="press-ink -ml-2 flex min-h-11 cursor-pointer items-center gap-1 rounded-key pr-3 pl-1 font-semibold text-ink"
				>
					<BackLine className="size-5" />
					{describeCount(backTo, "result")}
				</button>
			)}
			{unprinted && (
				<p className="wrap-anywhere mx-1 mt-2 mb-3 text-pretty text-sm leading-5">
					{`“${unprinted}” isn’t printed on these receipts`}
				</p>
			)}
			<StoreLinks stores={stores} />
			{picked && !isBeside && <FoundAnswer hit={picked} book={book} />}
			{list.length > 0 && (
				<Roll label="Results" className="mt-3">
					{picked && !isBeside && (
						<h2 className="pb-1 font-semibold text-ink">Also found</h2>
					)}
					<ul>
						{list.map((hit) => (
							<Result
								key={hit.thing.key}
								hit={hit}
								book={book}
								isOpen={isBeside && hit === picked}
								onPick={(event) => {
									note(event);
									find.pick(hit.thing);
								}}
							/>
						))}
					</ul>
					{count > MAX_LISTED && (
						<p className="pt-3 text-center text-sm">
							{`${MAX_LISTED} of ${count}. Type more to see fewer.`}
						</p>
					)}
				</Roll>
			)}
		</>
	);
}

/** The search is open before there are prices to look in. */
export const FindWaiting = ({
	hasFailed,
	onTryAgain,
}: {
	hasFailed: boolean;
	onTryAgain: () => void;
}) =>
	hasFailed ? (
		<div role="alert" className="px-3 py-10 text-center">
			<h2 className="font-semibold text-ink text-xl">
				Couldn't load your prices
			</h2>
			<p className="mt-1">Check your connection.</p>
			<button
				type="button"
				onClick={onTryAgain}
				className="press-ink mt-2 min-h-12 cursor-pointer rounded-key px-4 font-medium text-ink"
			>
				Try again
			</button>
		</div>
	) : (
		<PaperWaiting />
	);

/** The answer a search came to. What is typed into it goes with the product. */
export const FoundAnswer = ({
	hit: { thing, articles },
	book,
}: {
	hit: Hit;
	book: PriceBook;
}) => <Answer key={thing.key} book={book} thing={thing} articles={articles} />;

function Result({
	hit: { thing, articles },
	book,
	isOpen,
	onPick,
}: {
	hit: Hit;
	book: PriceBook;
	isOpen: boolean;
	onPick: (event: React.MouseEvent) => void;
}) {
	return (
		<li className="grid">
			<button
				id={rowId(thing.key)}
				type="button"
				aria-current={isOpen || undefined}
				onClick={onPick}
				className="found-row cursor-pointer"
			>
				<RowContent
					picture={thing.picture}
					text={foundRow(book, thing, articles)}
				/>
			</button>
		</li>
	);
}

/** A store that was typed: its receipts are a list of their own. */
function StoreLinks({ stores }: { stores: PriceStore[] }) {
	if (stores.length === 0) return null;
	return (
		<ul className="mt-3 mb-3 grid gap-2">
			{stores.map(({ name, trips }) => (
				<li key={name}>
					<Link
						to={storeListHref(name)}
						className="focus-ring flex min-h-13 items-center gap-3 rounded-key border border-rule/55 bg-card px-3 py-2 font-medium text-ink hover:border-rule"
					>
						<ReceiptLine className="size-5 shrink-0" />
						<span className="wrap-anywhere min-w-0 flex-1">
							{`Receipts from ${name}`}
						</span>
						<span className="printed font-medium">{trips}</span>
						<GoLine className="size-3 shrink-0 opacity-55" />
					</Link>
				</li>
			))}
		</ul>
	);
}

/** What one could be looking for, a tap each. */
const Chips = ({
	things,
	onPick,
}: {
	things: Thing[];
	onPick: (thing: Thing) => void;
}) => (
	<ul className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-2">
		{things.map((thing) => (
			<li key={thing.key} className="grid">
				<button
					type="button"
					onClick={() => onPick(thing)}
					className="focus-ring flex min-h-13 cursor-pointer items-center gap-2 rounded-key bg-card px-3 py-2 text-left font-medium text-ink leading-5 hover:shadow-[inset_0_0_0_1px_var(--role-rule)]"
				>
					<FoodPicture name={thing.picture} className="size-7 shrink-0" />
					<span className="wrap-anywhere min-w-0 flex-1">{thing.name}</span>
				</button>
			</li>
		))}
	</ul>
);

function NothingFound({
	near,
	book,
	onPick,
}: {
	near: Thing[];
	book: PriceBook;
	onPick: (thing: Thing) => void;
}) {
	return (
		<div className="pt-4">
			<div className="flex items-center gap-3 px-1">
				<FoodPicture name="bag" className="size-13 shrink-0" />
				<div className="min-w-0">
					<h2 className="font-semibold text-ink text-lg leading-6">
						Not on your receipts
					</h2>
					<p className="text-pretty leading-5">
						{near.length > 0
							? "Did you mean:"
							: "Many receipts don’t print the brand. Pick what it is."}
					</p>
				</div>
			</div>
			<div className="mt-4">
				{near.length > 0 ? (
					<Chips things={near} onPick={onPick} />
				) : (
					<Roll label="All prices">
						<GroupRows groups={groupsOf(book)} />
					</Roll>
				)}
			</div>
		</div>
	);
}
