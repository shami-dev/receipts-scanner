import type { ReactNode } from "react";
import { SheetLink } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { GoLine } from "~/components/line-icons";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";
import type { RowText } from "~/lib/prices/answer-words";
import type { PriceGroup } from "~/lib/prices/groups";
import { sheetId } from "~/lib/prices/sheets";

/** A torn strip of paper, as the lists are printed on. */
export const Roll = ({
	label,
	className = "",
	children,
}: {
	label?: string;
	className?: string;
	children: ReactNode;
}) => (
	<section aria-label={label} className={`roll-shade ${className}`}>
		<div className="roll">{children}</div>
	</section>
);

/** "0.99/kg", the unit quieter than the figure. */
export const Price = ({ price, unit }: { price: string; unit: string }) => (
	<span className="printed shrink-0 text-right text-ink">
		{price}
		{unit && (
			<small className="font-normal font-sans text-base-content text-sm tracking-normal">
				{unit}
			</small>
		)}
	</span>
);

/** One product of a list: what it is, where, and for how much. */
export const RowContent = ({
	picture,
	text: { name, detail, price, unit },
}: {
	picture: FoodPictureName;
	text: RowText;
}) => (
	<>
		<FoodPicture name={picture} className="size-8 shrink-0" />
		<span className="min-w-0 flex-1 wrap-anywhere font-medium leading-5">
			{name}
			<small className="block font-normal text-base-content text-sm leading-4.5">
				{detail}
			</small>
		</span>
		<Price price={price} unit={unit} />
	</>
);

const SHEET_ROW =
	"press-ink -mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 py-1 text-left text-ink";

/** The same as a row of a sheet, that opens the next one. */
export const SheetRow = ({
	sheet,
	picture,
	text,
}: {
	sheet: string;
	picture: FoodPictureName;
	text: RowText;
}) => (
	<li>
		<SheetLink sheet={sheet} className={SHEET_ROW}>
			<RowContent picture={picture} text={text} />
			<GoLine className="-ml-1 size-3 shrink-0 opacity-55" />
		</SheetLink>
	</li>
);

/** The food groups of the price list, each opening its products. */
export const GroupRows = ({ groups }: { groups: PriceGroup[] }) => (
	<ul>
		{groups.map(({ id, name, color, things }) => (
			<li key={id}>
				<SheetLink
					sheet={sheetId({ kind: "group", group: id })}
					className="press-ink -mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 font-medium text-ink"
				>
					<Spot color={color} />
					<span className="flex-1">{name}</span>
					<span className="printed font-medium">{things.length}</span>
					<GoLine className="size-3 shrink-0 opacity-55" />
				</SheetLink>
			</li>
		))}
	</ul>
);

export const Spot = ({ color }: { color: string }) => (
	<span
		aria-hidden
		className="size-3 shrink-0 rounded-sm"
		style={{ background: color }}
	/>
);
