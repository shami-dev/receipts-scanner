import {
	CategorySwatch,
	categoryFill,
} from "~/components/dashboard/category-swatch";
import { SlipComparison } from "~/components/dashboard/slip-comparison";
import { ReceiptSlip, SlipRule } from "~/components/ui/receipt-slip";
import type { CategoryBar } from "~/lib/category-breakdown";
import {
	describeCount,
	formatAmount,
	formatCurrency,
	formatShareLabel,
} from "~/lib/format";
import type { MonthlySpending } from "~/lib/period-comparison";

interface SpendingSlipProps {
	/** Names the slip for a screen reader — "December spending". */
	label: string;
	/** What was paid, the figure the comparison uses too. */
	totalCents: number;
	receiptCount: number;
	itemCount: number;
	/** "1–30 Dec 2026". Printed only where nothing else on the slip dates it. */
	datesText: string;
	/** `null` for a period with no receipts. */
	spending: MonthlySpending | null;
	/** Largest first, the uncategorised remainder last. */
	categories: CategoryBar[];
	/** `""` for no filter. */
	activeCategoryId: string;
	/** Clicking the active category again is how a filter clears. */
	onCategoryClick: (id: string) => void;
}

/**
 * The page's answer, as one receipt: the period's total, how it compares, what
 * it went on, and a barcode at the foot striped in the categories' shares.
 *
 * Last 6 months draws its months in a section of its own (`MonthlySpending`),
 * so its slip goes straight from the total to the categories.
 */
export function SpendingSlip({
	label,
	totalCents,
	receiptCount,
	itemCount,
	datesText,
	spending,
	categories,
	activeCategoryId,
	onCategoryClick,
}: SpendingSlipProps) {
	const dated =
		(spending?.kind === "comparison" && !spending.namedBars) ||
		(spending?.kind === "alone" && spending.reasonGivesDates);
	const hasCategories = categories.length > 0;

	return (
		<ReceiptSlip label={label}>
			<div className="text-center">
				<Total cents={totalCents} />
				<p className={dated ? "sr-only" : "mt-1 text-slip-muted"}>
					{datesText}
				</p>
				{receiptCount > 0 && (
					<p className="mt-1 text-slip-muted">
						{describeCount(receiptCount, "receipt")},{" "}
						{describeCount(itemCount, "item")}
					</p>
				)}
			</div>

			{spending?.kind !== "months" && (
				<>
					<SlipRule />
					{spending === null ? (
						<p className="text-center">No receipts in this period</p>
					) : spending.kind === "comparison" ? (
						<SlipComparison comparison={spending} />
					) : (
						<div className="text-balance text-center">
							<p>{spending.reason}</p>
							{spending.note && (
								<p className="mt-1 text-slip-muted text-xs">{spending.note}</p>
							)}
						</div>
					)}
				</>
			)}

			{hasCategories && (
				<>
					<SlipRule />
					<CategoryRows
						categories={categories}
						totalCents={totalCents}
						activeCategoryId={activeCategoryId}
						onCategoryClick={onCategoryClick}
					/>
					<SlipRule />
					<Barcode
						categories={categories}
						activeCategoryId={activeCategoryId}
					/>
				</>
			)}
		</ReceiptSlip>
	);
}

/** Mono sets the point in a full column; drawn in, the euros and cents read as one figure. */
function Total({ cents }: { cents: number }) {
	const [euros, rest] = formatCurrency(cents).split(".");
	return (
		<p className="font-semibold text-4xl tracking-[-0.02em] sm:text-5xl">
			<span className="sr-only">Total spent: {formatCurrency(cents)}</span>
			<span aria-hidden="true">
				{euros}
				<span className="mx-[-0.12em]">.</span>
				{rest}
			</span>
		</p>
	);
}

/**
 * One row per category. A real category is a button that filters the
 * subcategories; the uncategorised remainder and an id the taxonomy no longer
 * knows have none to filter to, so theirs is only a row.
 *
 * Item prices can come to more than was paid — money off a whole receipt, a
 * refund that outweighs its category — so a last row takes that off again,
 * and the slip adds up to the total printed on it.
 */
function CategoryRows({
	categories,
	totalCents,
	activeCategoryId,
	onCategoryClick,
}: Pick<
	SpendingSlipProps,
	"categories" | "totalCents" | "activeCategoryId" | "onCategoryClick"
>) {
	const amounts = categories.map((bar) => formatAmount(bar.cents));
	const offCents =
		totalCents - categories.reduce((sum, bar) => sum + bar.cents, 0);
	if (offCents < 0) amounts.push(formatAmount(offCents));
	const amountWidth = `max(3.5rem, ${Math.max(...amounts.map((a) => a.length))}ch)`;

	const row = "flex min-h-11 w-full items-center gap-3 lg:min-h-10";

	return (
		<ul aria-label="Spending by category, largest first" className="-my-2">
			{categories.map((bar, i) => {
				const share = formatShareLabel(bar.sharePercent);
				const active = bar.id === activeCategoryId;
				const content = (
					<>
						<CategorySwatch
							colorVar={bar.colorVar}
							hatched={bar.hatched}
							faded={activeCategoryId !== "" && !active}
						/>
						<span className="min-w-0 flex-1">{bar.label}</span>
						<span className="font-normal text-slip-muted">{share}</span>
						<Amount cents={bar.cents} text={amounts[i]} width={amountWidth} />
					</>
				);
				return (
					<li key={bar.id}>
						{bar.categoryId === null ? (
							<div className={row}>{content}</div>
						) : (
							<button
								type="button"
								aria-label={`${bar.label}, ${formatCurrency(bar.cents)}, ${share}`}
								aria-pressed={active}
								onClick={() => onCategoryClick(bar.id)}
								className={`row-wash cursor-pointer text-left ${row} ${active ? "font-semibold" : ""}`}
							>
								{content}
							</button>
						)}
					</li>
				);
			})}
			{offCents < 0 && (
				<li className={row}>
					<span className="min-w-0 flex-1">Discounts and refunds</span>
					<Amount
						cents={offCents}
						text={formatAmount(offCents)}
						width={amountWidth}
					/>
				</li>
			)}
		</ul>
	);
}

/** A row's figure, printed without the € the total already carries, and read out with it. */
function Amount({
	cents,
	text,
	width,
}: {
	cents: number;
	text: string;
	width: string;
}) {
	return (
		<span className="shrink-0 text-right" style={{ width }}>
			<span className="sr-only">{formatCurrency(cents)}</span>
			<span aria-hidden="true">{text}</span>
		</span>
	);
}

/**
 * A barcode whose stripes are coloured by category, each as wide as its share.
 * Decoration: the rows above it say the same in words.
 */
function Barcode({
	categories,
	activeCategoryId,
}: Pick<SpendingSlipProps, "categories" | "activeCategoryId">) {
	return (
		<div aria-hidden="true" className="flex h-12 gap-1 lg:h-14">
			{categories.map((bar) => (
				<span
					key={bar.id}
					className={`barcode-stripes min-w-1 basis-0 transition-opacity ${
						activeCategoryId !== "" && bar.id !== activeCategoryId
							? "opacity-40"
							: ""
					}`}
					style={{ flexGrow: Math.max(0, bar.cents), ...categoryFill(bar) }}
				/>
			))}
		</div>
	);
}
