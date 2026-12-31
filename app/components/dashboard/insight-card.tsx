import { type CSSProperties, Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import { SheetLink } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { GoLine } from "~/components/line-icons";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";
import type {
	BiggestCard,
	Card,
	DrinksCard,
	EggsCard,
	FirstCard,
	GoneCard,
	HintCard,
	MeatCard,
	MovesCard,
	NutsCard,
	OftenCard,
	PlantsCard,
	PriceCard,
	RivalsCard,
	SmallestCard,
	StoresCard,
	StreakCard,
	TripsCard,
	WeekdayCard,
} from "~/lib/insights/types";

/**
 * The cards beside the receipt, each a drawing of one thing about the period.
 * What they show is worked out in `lib/insights`; how they are drawn is in
 * `styles/dashboard.css`.
 *
 * To a screen reader a card is one link that says all of it in words, and the
 * drawing is hidden.
 */
export function InsightCard({ card }: { card: Card }) {
	const { background, hue, isDuo } = lookOf(card);
	return (
		<section
			className={`insight ${background}`}
			data-size={card.size}
			style={vars({ "--hue": hue })}
		>
			{card.id === "hint" ? (
				<Hint card={card} />
			) : (
				<>
					<SheetLink
						sheet={card.id}
						className="insight-hit"
						aria-label={card.says}
					/>
					<div
						className="insight-body"
						data-duo={isDuo || undefined}
						aria-hidden="true"
					>
						<Drawing card={card} />
					</div>
					<GoLine className="absolute top-4 right-2 size-3 opacity-55" />
				</>
			)}
		</section>
	);
}

/** Custom properties, which React's style type doesn't know. */
export const vars = (
	properties: Record<`--${string}`, string | number | undefined>,
): CSSProperties => properties as CSSProperties;

function lookOf(card: Card): {
	background: string;
	hue?: string;
	isDuo?: boolean;
} {
	switch (card.id) {
		case "streak":
			return { background: "washed", hue: card.color };
		case "gone":
		case "often":
			return { background: "washed", hue: card.color, isDuo: true };
		case "eggs":
			return { background: "bg-(--draw-nest)", isDuo: true };
		case "smallest":
			return { background: "bg-(--draw-till) text-white", isDuo: true };
		case "biggest":
			return { background: "bg-(--draw-till) text-white" };
		case "drinks":
			return { background: "bg-(--draw-glass)" };
		case "stores":
			return { background: "bg-(--draw-sky)" };
		case "trips":
		case "weekday":
		case "price":
		case "first":
			return { background: "", isDuo: true };
		default:
			return { background: "" };
	}
}

function Drawing({ card }: { card: Exclude<Card, HintCard> }) {
	switch (card.id) {
		case "trips":
			return <Trips card={card} />;
		case "weekday":
			return <Weekdays card={card} />;
		case "rivals":
			return <Rivals card={card} />;
		case "eggs":
			return <Eggs card={card} />;
		case "price":
			return <Price card={card} />;
		case "often":
			return <Often card={card} />;
		case "smallest":
			return <Smallest card={card} />;
		case "first":
			return <First card={card} />;
		case "gone":
			return <Gone card={card} />;
		case "meat":
			return <Meat card={card} />;
		case "drinks":
			return <Drinks card={card} />;
		case "stores":
			return <Stores card={card} />;
		case "nuts":
			return <Nuts card={card} />;
		case "plants":
			return <Plants card={card} />;
		case "streak":
			return <Streak card={card} />;
		case "biggest":
			return <Biggest card={card} />;
		case "moves":
			return <Moves card={card} />;
	}
}

/* ---------- Pieces ---------- */

const Label = ({ children }: { children: ReactNode }) => (
	<p className="font-medium">{children}</p>
);

/** "11 trips": a figure and what it counts. */
const Figure = ({ value, unit }: { value: ReactNode; unit: string }) => (
	<p>
		<span className="insight-figure">{value}</span>
		<span className="insight-unit">{unit}</span>
	</p>
);

/** The same drawing or box over and over; nothing tells one from the next. */
const repeat = (count: number, draw: (index: number) => ReactNode) =>
	Array.from({ length: count }, (_, index) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: identical pieces in a fixed order
		<Fragment key={index}>{draw(index)}</Fragment>
	));

const Food = ({
	name,
	off,
	blank,
}: {
	name: FoodPictureName;
	off?: boolean;
	blank?: boolean;
}) => (
	<FoodPicture
		name={name}
		className="food"
		data-off={off || undefined}
		data-blank={blank || undefined}
	/>
);

/* ---------- Trips and stores ---------- */

function Trips({ card }: { card: TripsCard }) {
	const isSixWeeks = card.days.length > 35;
	return (
		<>
			<div>
				<Figure value={card.count} unit={card.count === 1 ? "trip" : "trips"} />
				<p className="whitespace-nowrap">{card.note}</p>
			</div>
			<div className="calendar art" data-six={isSixWeeks || undefined}>
				{repeat(card.days.length, (index) => (
					<i data-day={card.days[index]} />
				))}
			</div>
		</>
	);
}

function Weekdays({ card }: { card: WeekdayCard }) {
	return (
		<>
			<div>
				<Figure value={card.count} unit={card.count === 1 ? "trip" : "trips"} />
				<p className="whitespace-nowrap">{card.note}</p>
			</div>
			<div className="bars weekdays art" style={vars({ "--labels": "20px" })}>
				{repeat(card.bars.length, (index) => {
					const { label, height, isTop } = card.bars[index];
					return (
						<div
							data-top={isTop || undefined}
							style={vars({ "--tall": height })}
						>
							<i />
							<span className="printed">{label}</span>
						</div>
					);
				})}
			</div>
		</>
	);
}

function Smallest({ card }: { card: SmallestCard }) {
	return (
		<>
			<div>
				<Label>Smallest trip</Label>
				{card.size === "wide" && (
					<p className="insight-figure text-white">{card.total}</p>
				)}
			</div>
			<div className="stub">
				{card.store && <p className="uppercase">{card.store}</p>}
				<p>{card.date}</p>
				{repeat(card.items.length, (index) => (
					<p>{card.items[index]}</p>
				))}
				{card.more && <p>{card.more}</p>}
				<b>{card.total}</b>
			</div>
		</>
	);
}

function Biggest({ card }: { card: BiggestCard }) {
	return (
		<>
			<Label>Biggest trips</Label>
			<p className="insight-title text-white">{card.title}</p>
			<div className="stubs">
				{repeat(card.papers.length, (index) => {
					const { total, store, date, height, parts } = card.papers[index];
					return (
						<div className="stub">
							<b>{total}</b>
							<p className="truncate uppercase">{store}</p>
							<p className="truncate">{date}</p>
							<div style={vars({ "--tall": height })}>
								{parts.map(({ cents, color }) => (
									<i
										key={color}
										style={{ flexGrow: cents, background: color }}
									/>
								))}
							</div>
						</div>
					);
				})}
			</div>
		</>
	);
}

function Stores({ card }: { card: StoresCard }) {
	return (
		<>
			<Figure value={card.count} unit="stores" />
			<p>{card.note}</p>
			<div className="street">
				{card.houses.map(({ store, windows }) => (
					<div key={store} className="house">
						<div>
							{repeat(windows, () => (
								<i />
							))}
						</div>
						<div />
					</div>
				))}
			</div>
			<div className="addresses">
				{card.houses.map(({ store, value }) => (
					<p key={store}>
						{store}
						<span className="printed block">{value}</span>
					</p>
				))}
			</div>
		</>
	);
}

/* ---------- Food ---------- */

function Meat({ card }: { card: MeatCard }) {
	return (
		<>
			<Label>Meat and fish</Label>
			<p className="insight-title pr-4">{card.title}</p>
			{card.before && (
				<p className="absolute top-[14px] right-7 flex items-center gap-1">
					<span className="h-[2px] w-4 bg-ink/62" />
					{card.before}
				</p>
			)}
			<div className="lanes">
				{card.lanes.map(({ animal, label, value, share, shareBefore }) => (
					<div key={animal} data-lane={animal}>
						<p>
							{label}
							<span className="printed block">{value}</span>
						</p>
						<div
							className="track"
							style={vars({ "--far": share, "--far-before": shareBefore })}
						>
							<i />
							<FoodPicture
								name={animal}
								data-fish={animal.endsWith("fish") || undefined}
								data-none={share === 0 || undefined}
							/>
							{card.before && <b />}
						</div>
					</div>
				))}
			</div>
		</>
	);
}

/** Dark words on a light drink and white ones on a dark one. */
function inkOn(color: string): string {
	const value = Number.parseInt(color.slice(1), 16);
	const light = (channel: number) => {
		const part = channel / 255;
		return part <= 0.04 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
	};
	const luminance =
		0.2126 * light(value >> 16) +
		0.7152 * light((value >> 8) & 255) +
		0.0722 * light(value & 255);
	return luminance > 0.18 ? "#021431" : "#ffffff";
}

function Drinks({ card }: { card: DrinksCard }) {
	return (
		<>
			<Label>Drinks</Label>
			<Figure value={card.total} unit={card.unit} />
			<div className="pour">
				{card.layers.map(({ label, value, amount, color }) => (
					<p
						key={label}
						style={{ flexGrow: amount, background: color, color: inkOn(color) }}
					>
						{label}
						<span className="printed">{value}</span>
					</p>
				))}
			</div>
		</>
	);
}

/** Five rows of a tray, all the card has room for. */
const MOST_EGGS_DRAWN = 45;

function Eggs({ card }: { card: EggsCard }) {
	return (
		<>
			<div>
				<Figure value={card.count} unit="eggs" />
				<p>{card.note}</p>
			</div>
			{card.showHen ? (
				<div className="art">
					<FoodPicture name="hen" className="nest-hen" />
				</div>
			) : (
				<div className="eggs art">
					{repeat(Math.min(MOST_EGGS_DRAWN, card.count), () => (
						<i />
					))}
				</div>
			)}
		</>
	);
}

function Price({ card }: { card: PriceCard }) {
	return (
		<>
			<div>
				<p className="pr-3 font-medium">{card.name}</p>
				<p className="insight-figure">{card.price}</p>
				<p>{card.note}</p>
			</div>
			<div className="climb art">
				<svg
					viewBox="0 0 144 36"
					preserveAspectRatio="none"
					fill="none"
					aria-hidden="true"
				>
					<path d={card.area} fill="var(--draw-area)" />
					<path
						d={card.line}
						stroke="var(--color-primary)"
						strokeWidth="2.5"
						strokeLinejoin="round"
						vectorEffect="non-scaling-stroke"
					/>
				</svg>
				<Food name={card.picture} />
			</div>
		</>
	);
}

function Plants({ card }: { card: PlantsCard }) {
	return (
		<>
			<Figure value={card.count} unit="kinds of fruit and veg" />
			<div className="stripes mt-2 flex h-10">
				{card.stripes.map(({ name, color }) => (
					<i
						key={name}
						className="flex-1 rounded-[3px]"
						style={{ background: color }}
					/>
				))}
			</div>
		</>
	);
}

function Nuts({ card }: { card: NutsCard }) {
	return (
		<>
			<Label>Nuts</Label>
			<p className="insight-title pr-4">{card.title}</p>
			<div className="my-2 grid gap-1">
				{card.rows.map(({ label, value, picture, loose, inJar }) => (
					<div key={label} className="shelf">
						<p>{label}</p>
						<div>
							{inJar > 0 && (
								<span>
									{repeat(inJar, () => (
										<FoodPicture name={picture} />
									))}
								</span>
							)}
							{repeat(loose, () => (
								<FoodPicture name={picture} />
							))}
						</div>
						<span className="printed">{value}</span>
					</div>
				))}
			</div>
			<p>{card.note}</p>
		</>
	);
}

/* ---------- Habits ---------- */

function Rivals({ card }: { card: RivalsCard }) {
	return (
		<div className="duel">
			{card.sides.map(({ name, amount, color, picture, share }) => (
				<div
					key={name}
					style={{ ...vars({ "--hue": color }), flexGrow: share }}
				>
					<p>
						<span className="font-medium">{name}</span>
						<span className="printed">{amount}</span>
					</p>
					<Food name={picture} />
				</div>
			))}
		</div>
	);
}

function Streak({ card }: { card: StreakCard }) {
	return (
		<>
			<Label>{card.label}</Label>
			<p className="insight-title pr-4">{card.title}</p>
			<div className="run" data-many={card.weeks > 23 || undefined}>
				{repeat(card.weeks, () => (
					<Food name={card.picture} />
				))}
				{card.isOpen && <i>?</i>}
			</div>
		</>
	);
}

/** Trips up to here are each drawn, bought or not; past it only the bought. */
const FEW_TRIPS = 16;
const FEW_TIMES = 12;

function Often({ card }: { card: OftenCard }) {
	const { count, trips, isYear, ticks, picture } = card;
	const drawsTrips = !isYear && trips <= FEW_TRIPS;
	const drawsTimes = !isYear && !drawsTrips && count <= FEW_TIMES;
	const drawn = drawsTimes ? ticks.filter(({ isOn }) => isOn) : ticks;
	const perRow =
		drawsTimes && count < 7
			? Math.max(count, 5)
			: Math.max(5, Math.ceil(drawn.length / 2));
	return (
		<>
			<div>
				{card.name.length < 15 && <Label>Bought often</Label>}
				<p className="insight-title pr-3">{card.name}</p>
				<p>
					in <span className="printed">{count}</span> of{" "}
					<span className="printed">{trips}</span> trips
				</p>
			</div>
			{drawsTrips || drawsTimes ? (
				<div
					className="art grid gap-[3px]"
					style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}
				>
					{repeat(drawn.length, (index) => (
						<Food name={picture} off={!drawn[index].isOn} />
					))}
				</div>
			) : (
				<div className="ticks art">
					{repeat(ticks.length, (index) => (
						<i
							data-off={!ticks[index].isOn || undefined}
							style={vars({ "--tall": Math.max(0.08, ticks[index].height) })}
						/>
					))}
				</div>
			)}
		</>
	);
}

function First({ card }: { card: FirstCard }) {
	return (
		<>
			<Label>First time</Label>
			<div className="art grid gap-1 font-medium text-ink text-sm">
				{card.items.map(({ name, picture }) => (
					<p key={name} className="flex items-center gap-2">
						<FoodPicture name={picture} className="size-6 shrink-0" />
						{name}
					</p>
				))}
			</div>
		</>
	);
}

function Gone({ card }: { card: GoneCard }) {
	return (
		<>
			<div>
				<Label>Given up?</Label>
				<p className="insight-title">{card.title}</p>
			</div>
			<div className="art grid grid-cols-6 gap-[3px] text-center font-medium">
				{repeat(card.months.length, (index) => {
					const { label, isOn, isBlank } = card.months[index];
					return (
						<div>
							<Food name={card.picture} off={!isOn} blank={isBlank} />
							{label}
						</div>
					);
				})}
			</div>
		</>
	);
}

function Moves({ card }: { card: MovesCard }) {
	return (
		<>
			<p className="insight-title pr-4">{card.title}</p>
			<div className="mt-2 grid gap-1 text-base">
				{card.rows.map(({ name, change, picture }) => (
					<p key={name} className="flex items-center gap-2">
						<FoodPicture name={picture} className="size-7 shrink-0" />
						<span className="min-w-0 truncate">{name}</span>
						<span className="printed ml-auto">{change}</span>
					</p>
				))}
			</div>
		</>
	);
}

/* ---------- The last line of a short page ---------- */

function Hint({ card }: { card: HintCard }) {
	return (
		<div className="flex items-center justify-between gap-3 p-3">
			<p>{card.says}</p>
			{card.period && (
				<Link
					to={`?period=${card.period}`}
					replace
					className="btn btn-soft focus-ring h-11 shrink-0 rounded-key text-ink"
				>
					{card.link}
				</Link>
			)}
		</div>
	);
}
