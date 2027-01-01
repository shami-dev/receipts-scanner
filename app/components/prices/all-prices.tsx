import { SheetLink } from "~/components/dashboard/sheet-link";
import { GroupRows, Roll, RowContent, Spot } from "~/components/prices/rows";
import { describeCount } from "~/lib/format";
import { latestRow } from "~/lib/prices/answer-words";
import { groupsOf } from "~/lib/prices/groups";
import { sheetId } from "~/lib/prices/sheets";
import type { PriceBook } from "~/lib/prices/types";

/** The price list by food group. Under the rest of the page, a row a group. */
export const AllPrices = ({ book }: { book: PriceBook }) => (
	<div className="price-index desk:hidden">
		<Roll label="All prices">
			<header className="flex items-center justify-between pb-2">
				<h2 className="font-semibold text-ink text-lg leading-6">All prices</h2>
				<span className="printed font-medium text-sm">
					{describeCount(book.things.length, "product")}
				</span>
			</header>
			<GroupRows groups={groupsOf(book)} />
		</Roll>
	</div>
);

/** The same from `desk` on, where there is room to have all of it in view. */
export const PriceList = ({ book }: { book: PriceBook }) => (
	<div className="mt-4">
		{groupsOf(book).map(({ id, name, color, things }) => (
			<Roll key={id} label={name}>
				<header className="flex items-center gap-2 pb-1">
					<Spot color={color} />
					<h2 className="flex-1 font-semibold text-ink">{name}</h2>
					<span className="printed font-medium text-sm">{things.length}</span>
				</header>
				<ul>
					{things.map((thing) => (
						<li key={thing.key}>
							<SheetLink
								sheet={sheetId({ kind: "thing", key: thing.key })}
								className="found-row"
							>
								<RowContent
									picture={thing.picture}
									text={latestRow(book, thing)}
								/>
							</SheetLink>
						</li>
					))}
				</ul>
			</Roll>
		))}
	</div>
);

/** Paper on its way, before it is known what is on it. */
export const PaperWaiting = ({ className = "" }: { className?: string }) => (
	<div aria-hidden className={`mt-4 ${className}`}>
		<Roll>
			<div className="grid gap-5 py-2">
				{["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-2/3", "w-1/2"].map(
					(width, index) => (
						<span
							// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of lines
							key={index}
							className={`h-4 animate-pulse rounded-sm bg-quiet motion-reduce:animate-none ${width}`}
						/>
					),
				)}
			</div>
		</Roll>
	</div>
);
