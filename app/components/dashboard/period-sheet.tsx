import { Link } from "react-router";
import {
	ownPeriodHref,
	type PeriodHref,
} from "~/components/dashboard/dashboard-stage";
import { BottomSheet } from "~/components/ui/bottom-sheet";
import {
	MONTH_NAMES,
	monthKey,
	monthKeyOf,
	monthOf,
	shortMonth,
	yearOf,
	yearsOf,
} from "~/lib/insights/period";

/** Which month or year to show. Months without receipts can't be picked. */
export function PeriodSheet({
	current,
	months,
	today,
	hrefOf = ownPeriodHref,
	onClose,
}: {
	current: string;
	/** Every month with receipts, oldest first. */
	months: readonly string[];
	today: number;
	hrefOf?: PeriodHref;
	onClose: () => void;
}) {
	const year = yearOf(today);
	const quick = [
		{ name: "This month", period: monthKeyOf(today) },
		{
			name: "Last month",
			period:
				monthOf(today) === 0
					? monthKey(year - 1, 11)
					: monthKey(year, monthOf(today) - 1),
		},
		{ name: "This year", period: String(year) },
	];
	const scanned = new Set(months);
	return (
		<BottomSheet view="period" title="Pick a period" onClose={onClose}>
			<div className="grid grid-cols-3 gap-2 pt-4">
				{quick.map(({ name, period }) => (
					<PeriodButton
						key={name}
						period={period}
						current={current}
						hrefOf={hrefOf}
					>
						{name}
					</PeriodButton>
				))}
			</div>
			{yearsOf(months)
				.reverse()
				.map((shownYear) => (
					<section key={shownYear}>
						<div className="flex items-center justify-between pt-5 pb-2">
							<h3 className="font-semibold text-ink">{shownYear}</h3>
							<PeriodButton
								period={shownYear}
								current={current}
								hrefOf={hrefOf}
							>
								Whole year
							</PeriodButton>
						</div>
						<div className="grid grid-cols-4 gap-2">
							{MONTH_NAMES.map((name, month) => {
								const period = monthKey(Number(shownYear), month);
								return (
									<PeriodButton
										key={name}
										period={period}
										current={current}
										hrefOf={hrefOf}
										label={`${name} ${shownYear}`}
										isEmpty={!scanned.has(period)}
									>
										{shortMonth(month)}
									</PeriodButton>
								);
							})}
						</div>
					</section>
				))}
		</BottomSheet>
	);
}

const BUTTON =
	"focus-ring flex h-11 items-center justify-center rounded-key px-3 font-medium";

function PeriodButton({
	period,
	current,
	hrefOf,
	label,
	isEmpty = false,
	children,
}: {
	period: string;
	current: string;
	hrefOf: PeriodHref;
	label?: string;
	isEmpty?: boolean;
	children: string;
}) {
	if (isEmpty) {
		return (
			<span className={`${BUTTON} text-base-content/45`}>
				{children}
				<span className="sr-only">, no receipts</span>
			</span>
		);
	}
	const isCurrent = period === current;
	return (
		<Link
			to={hrefOf(period)}
			replace
			aria-label={label}
			aria-current={isCurrent || undefined}
			className={`${BUTTON} ${isCurrent ? "bg-ink text-card" : "bg-ink/8 text-ink hover:bg-ink/14"}`}
		>
			{children}
		</Link>
	);
}
