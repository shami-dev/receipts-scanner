import { type ReactNode, useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";
import { FoodPicture } from "~/components/food-picture";
import { DownLine } from "~/components/line-icons";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";
import { describeCount } from "~/lib/format";
import { receiptHref, receiptsPeriodHref } from "~/lib/receipts-link";
import {
	type Code as CodeOf,
	MAX_PICTURES,
	type MonthRow,
	type NextSlip,
	type PaperSlip as Slip,
	type Trip,
} from "~/lib/receipts-list";

/** Kept with a receipt opened from the list, which then is one step back. */
export const FROM_LIST = { isFromList: true };

/** A torn strip of paper. */
function Paper({ children }: { children: ReactNode }) {
	return (
		<div className="roll-shade">
			<div className="roll">{children}</div>
		</div>
	);
}

/** A week on one strip of paper, or a month of what a search found. */
export function PaperSlip({
	slip: { title, total, code, days },
	pickedId,
}: {
	slip: Slip;
	/** The receipt that is open, or on its way. */
	pickedId: string | null;
}) {
	return (
		<Paper>
			<header className="roll-head">
				<h2>{title}</h2>
				<p>{total}</p>
				{code && <Code code={code} className="h-3" />}
			</header>
			<ul>
				{days.map(({ day, date, weekday, says, trips }) => (
					<li key={day} className="roll-day">
						<p className="roll-date">
							<span aria-hidden>
								<b>{date}</b>
								{weekday}
							</span>
							<span className="sr-only">{`${weekday} ${says}`}</span>
						</p>
						<ul className="min-w-0">
							{trips.map((trip) => (
								<li key={trip.id}>
									<TripRow trip={trip} isPicked={trip.id === pickedId} />
								</li>
							))}
						</ul>
					</li>
				))}
			</ul>
		</Paper>
	);
}

/** The food groups of a week or month, as long as it was dear. */
function Code({
	code: { length, stripes },
	className,
}: {
	code: CodeOf;
	className: string;
}) {
	return (
		<div
			aria-hidden
			className={`roll-code ${className}`}
			style={{ width: `${length * 100}%` }}
		>
			<Stripes stripes={stripes} />
		</div>
	);
}

export const Stripes = ({ stripes }: Pick<CodeOf, "stripes">) =>
	stripes.map(({ width, color }, index) => (
		<i
			// biome-ignore lint/suspicious/noArrayIndexKey: stripes of a barcode, never reordered
			key={index}
			style={{ flexGrow: width, background: color }}
		/>
	));

function TripRow({ trip, isPicked }: { trip: Trip; isPicked: boolean }) {
	const { id, store, price, pictures, itemCount, isRepeat, hits, moreHits } =
		trip;
	const [params] = useSearchParams();
	const ref = useRef<HTMLAnchorElement>(null);
	// On a wide screen the list has its own scroll, and the one that is open can
	// be out of its view.
	useEffect(() => {
		if (isPicked) ref.current?.scrollIntoView({ block: "nearest" });
	}, [isPicked]);
	const isSearched = hits.length > 0;
	return (
		<Link
			ref={ref}
			to={receiptHref(id, params)}
			state={FROM_LIST}
			prefetch="intent"
			aria-current={isPicked ? "true" : undefined}
			data-searched={isSearched || undefined}
			className="trip"
		>
			<span className="trip-store">{store}</span>
			<span className="trip-price">{price}</span>
			{isSearched ? (
				<>
					{hits.map((hit, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: one receipt can have the same item twice, and the list never reorders
						<span key={index} className="trip-hit">
							<FoodPicture name={hit.picture} className="size-6 shrink-0" />
							<span className="min-w-0 flex-1">{hit.name}</span>
							<span className="printed">{hit.price}</span>
						</span>
					))}
					{moreHits > 0 && (
						<span className="col-span-full text-sm">
							{`${moreHits} more on this receipt`}
						</span>
					)}
				</>
			) : (
				<Basket pictures={pictures} itemCount={itemCount} />
			)}
			{isRepeat && (
				<span className="trip-twice">
					<span aria-hidden className="bang">
						!
					</span>
					Saved twice, counted once
				</span>
			)}
		</Link>
	);
}

/** How many pictures a narrow row has room for. */
const FEW_PICTURES = 7;

/**
 * What was bought, as far as it fits: all of it, or "+11" in the last place.
 * There are two widths of row, and CSS knows which one this is.
 */
function Basket({
	pictures,
	itemCount,
}: {
	pictures: FoodPictureName[];
	itemCount: number;
}) {
	const fits = (room: number) => (itemCount > room ? room - 1 : itemCount);
	const [few, many] = [fits(FEW_PICTURES), fits(MAX_PICTURES)];
	return (
		<span className="trip-basket">
			<span className="sr-only">{describeCount(itemCount, "item")}</span>
			<span aria-hidden className="trip-pictures">
				{pictures.slice(0, many).map((picture, index) => (
					<FoodPicture
						// biome-ignore lint/suspicious/noArrayIndexKey: the same picture can be there twice, and they never reorder
						key={index}
						name={picture}
						data-room={index < few ? undefined : "much"}
						className="size-6 shrink-0"
					/>
				))}
				{itemCount > few && <b data-room="little">{`+${itemCount - few}`}</b>}
				{itemCount > many && <b data-room="much">{`+${itemCount - many}`}</b>}
			</span>
		</span>
	);
}

/** A year on one strip: each month's stripes are as long as it was dear. */
export function YearSlip({ rows }: { rows: MonthRow[] }) {
	return (
		<Paper>
			<ul>
				{rows.map(({ period, name, receipts, total, code }) => (
					<li key={period}>
						<Link to={receiptsPeriodHref(period)} className="trip py-3">
							<span className="trip-store">
								{name}
								<small className="ml-2 font-normal text-base-content text-sm">
									{receipts}
								</small>
							</span>
							<span className="trip-price">{total}</span>
							<Code code={code} className="col-span-full h-7" />
						</Link>
					</li>
				))}
			</ul>
		</Paper>
	);
}

/** One more week. A link, so that it is there again after going back. */
export function ShowNext({ next, to }: { next: NextSlip; to: string }) {
	return (
		<Link
			to={to}
			replace
			preventScrollReset
			className="focus-ring flex min-h-13 items-center justify-center gap-3 rounded-key border border-rule/55 bg-card px-4 py-2 font-medium text-ink hover:border-rule"
		>
			<DownLine className="size-4 shrink-0" />
			<span>
				{`Show ${next.title}`}
				<span className="font-normal text-base-content text-sm">{`, ${next.receipts}`}</span>
			</span>
		</Link>
	);
}
