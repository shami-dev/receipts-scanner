import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { FoodPicture } from "~/components/food-picture";
import { GoLine } from "~/components/line-icons";
import { BottomSheet } from "~/components/ui/bottom-sheet";
import { describeCount, formatCurrency } from "~/lib/format";
import { itemLook } from "~/lib/item-look";
import { itemRow } from "~/lib/item-row";
import { lineDiscountCents } from "~/lib/line-discount";
import { linePackSize, pricePerMeasureText } from "~/lib/pack-size";
import type { OtherTimes } from "~/lib/receipt-context";
import type { ReceiptItemDraft } from "~/lib/receipt-draft";
import { narrowedHref, receiptHref } from "~/lib/receipts-link";
import { isMeasuredUnit } from "~/lib/reconciliation";

const LINE =
	"press-ink -mx-2 flex min-h-13 items-center gap-3 rounded-lg px-2 py-1";

/** What one item was, and the other receipts it is on. */
export function ItemSheet({
	entry,
	currency,
	times: { productTypeId, latest, count },
	onClose,
}: {
	entry: ReceiptItemDraft;
	currency: string;
	times: OtherTimes;
	onClose: () => void;
}) {
	const [params] = useSearchParams();
	const { item } = entry;
	const { name, printedName, place } = itemRow(entry);
	return (
		<BottomSheet
			view={name}
			title={name}
			note={printedName}
			picture={
				<FoodPicture name={itemLook(item).picture} className="size-10" />
			}
			onClose={onClose}
		>
			<dl className="pt-2">
				{facts(entry, currency).map(([label, value]) => (
					<div key={label} className="flex justify-between gap-4 py-2">
						<dt>{label}</dt>
						<dd className="printed text-right text-ink">{value}</dd>
					</div>
				))}
				{place && (
					<div className="flex justify-between gap-4 py-2">
						<dt>Category</dt>
						<dd className="text-right font-medium text-ink">{place}</dd>
					</div>
				)}
			</dl>
			{latest.length > 0 && (
				<section className="mt-2 border-quiet border-t pt-4">
					<h3 className="mb-1 font-semibold text-ink">Also bought</h3>
					<ul>
						{latest.map(({ id, store, day, price }) => (
							<li key={id}>
								<SheetExit to={receiptHref(id, params)}>
									<span className="min-w-0 flex-1 wrap-anywhere font-medium text-ink">
										{store}
										<span className="block font-normal text-base-content text-sm">
											{day}
										</span>
									</span>
									<span className="printed text-ink">{price}</span>
									<GoLine className="size-4 shrink-0 text-ink opacity-55" />
								</SheetExit>
							</li>
						))}
					</ul>
					{count > latest.length + 1 && (
						<SheetExit
							to={narrowedHref(params, { productType: productTypeId })}
						>
							<span className="flex-1 font-medium text-ink">
								{`See all ${describeCount(count, "receipt")}`}
							</span>
							<GoLine className="size-4 shrink-0 text-ink opacity-55" />
						</SheetExit>
					)}
				</section>
			)}
		</BottomSheet>
	);
}

/** Takes the place of the sheet in the history, so back leads to the receipt. */
const SheetExit = ({ to, children }: { to: string; children: ReactNode }) => (
	<Link to={to} replace className={LINE}>
		{children}
	</Link>
);

/** What the receipt says of it, as far as it does. */
function facts(
	{ item }: ReceiptItemDraft,
	currency: string,
): [label: string, value: string][] {
	const { quantity, unit, totalPriceCents } = item;
	const discountCents = lineDiscountCents(item);
	const isWeighed = isMeasuredUnit(unit);
	const size = isWeighed ? null : linePackSize(item);
	const perMeasure = pricePerMeasureText(item, currency);
	const [, price, measure] = /^(\S+) (per .+)$/.exec(perMeasure ?? "") ?? [];
	const all: [string, string | false | undefined][] = [
		["Paid", formatCurrency(totalPriceCents, currency)],
		["Discount", discountCents > 0 && formatCurrency(discountCents, currency)],
		["Weight", isWeighed && quantity !== null && `${quantity} ${unit}`],
		["Quantity", !isWeighed && (quantity ?? 1) > 1 && String(quantity)],
		["Size", size?.label],
		[`Price ${measure}`, measure !== undefined && price],
	];
	return all.flatMap(([label, value]) =>
		value ? [[label, value] as [string, string]] : [],
	);
}
