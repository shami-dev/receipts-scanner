import { useState } from "react";
import { SheetLink } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { vars } from "~/lib/css-vars";
import type { Change } from "~/lib/prices/compare";
import { changesTitle, changeText } from "~/lib/prices/compare-words";
import { sheetId } from "~/lib/prices/sheets";

/** Of each direction, on a phone and beside the list. */
const FEW = 3;
const SOME = 8;
/** The smallest change still has a bar to see. */
const SHORTEST = 0.04;

/**
 * What costs more or less than before in the same store: dearer to the right,
 * cheaper to the left, as far as it changed.
 */
export function Changes({ changes }: { changes: Change[] }) {
	const [isAll, setIsAll] = useState(false);
	if (changes.length === 0) return null;
	const up = changes.filter(({ by }) => by > 0);
	const down = changes.filter(({ by }) => by < 0).reverse();
	const furthest = Math.max(...changes.map(({ by }) => Math.abs(by)));
	const most = Math.max(up.length, down.length);
	return (
		<section
			className="changes"
			data-both={(up.length > 0 && down.length > 0) || undefined}
			aria-labelledby="changes-title"
		>
			<p className="text-sm leading-4.5">Same thing, same store</p>
			<h2
				id="changes-title"
				className="font-semibold text-ink text-lg leading-6"
			>
				{changesTitle(up.length, down.length)}
			</h2>
			<ul className="changes-rows">
				{[up, down].map((list) =>
					list
						.slice(0, isAll ? undefined : SOME)
						.map((change, index) => (
							<ChangeRow
								key={`${change.thing.key}|${change.article.store}|${change.article.plain}|${change.article.size}`}
								change={change}
								length={Math.max(SHORTEST, Math.abs(change.by) / furthest)}
								isOnlyBeside={!isAll && index >= FEW}
							/>
						)),
				)}
			</ul>
			{most > FEW && (
				<button
					type="button"
					aria-expanded={isAll}
					onClick={() => setIsAll(!isAll)}
					className={`focus-ring min-h-12 w-full cursor-pointer rounded-key border border-rule/55 font-semibold text-ink hover:border-rule ${most > SOME ? "" : "desk:hidden"}`}
				>
					{isAll ? "Show fewer" : `Show all ${changes.length}`}
				</button>
			)}
		</section>
	);
}

function ChangeRow({
	change,
	length,
	isOnlyBeside,
}: {
	change: Change;
	/** Of the furthest one, 0–1. */
	length: number;
	/** There is room for it from `desk` on. */
	isOnlyBeside: boolean;
}) {
	const { name, store, by, was, now, unit, says } = changeText(change);
	return (
		<li className={`change-item ${isOnlyBeside ? "max-desk:hidden" : ""}`}>
			<SheetLink
				sheet={sheetId({ kind: "thing", key: change.thing.key, store })}
				aria-label={says}
				className="change"
				data-cheaper={change.by < 0 || undefined}
			>
				<span className="change-name">
					{name}
					<small className="block font-normal text-base-content text-sm leading-4.5">
						{store}
					</small>
				</span>
				<span className="min-w-0">
					<span className="change-arm" style={vars({ "--by": length })}>
						<i />
						<FoodPicture name={change.thing.picture} />
						<strong>{by}</strong>
						<i />
					</span>
					<span className="change-prices">
						<s className="text-base-content">{was}</s>
						<b className="font-semibold">
							{now}
							{unit && (
								<small className="font-normal font-sans text-base-content text-sm tracking-normal">
									{unit}
								</small>
							)}
						</b>
					</span>
				</span>
			</SheetLink>
		</li>
	);
}
