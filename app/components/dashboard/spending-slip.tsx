import { Link } from "react-router";
import { SheetLink } from "~/components/dashboard/sheet-link";
import { GoLine } from "~/components/line-icons";
import { vars } from "~/lib/css-vars";
import type { PeriodView, SlipBar } from "~/lib/insights/types";

/**
 * The paper receipt that leads the page: what was spent, when, and on what.
 * Every line of it opens the list behind it.
 */
export function SpendingSlip({
	slip,
	isYear,
}: Pick<PeriodView, "slip" | "isYear">) {
	const [whole, cents] = slip.total.split(".");
	return (
		<div className="drop-shadow-[0_6px_14px_var(--paper-shadow)]">
			<div className="slip">
				<p
					className="slip-total"
					data-long={slip.total.length > 8 || undefined}
				>
					<span className="sr-only">{slip.total}</span>
					<span aria-hidden="true">
						{whole}
						<b>.</b>
						{cents}
					</span>
				</p>
				<p className="mt-1 text-center text-base-content text-sm">
					{slip.span && `${slip.span}, `}
					{slip.items}
				</p>
				<Tear />
				{slip.note && (
					<p className="mb-3 text-center font-semibold">{slip.note}</p>
				)}
				{isYear ? <MonthBars bars={slip.bars} /> : <WeekBars slip={slip} />}
				<Tear />
				<ul className="-my-2">
					{slip.rows.map(({ sheet, name, color, amount }) => (
						<li key={name}>
							<SheetLink
								sheet={sheet}
								className="press-ink -mx-1 flex h-11 items-center gap-3 rounded-field px-1"
							>
								<span
									className="size-3 shrink-0 rounded-sm"
									style={{ background: color }}
								/>
								<span className="min-w-0 flex-1 truncate">{name}</span>
								<span className="font-semibold">{amount}</span>
								<GoLine className="-mr-1 size-3 shrink-0 opacity-55" />
							</SheetLink>
						</li>
					))}
				</ul>
				<Tear />
				<div className="slip-code" aria-hidden="true">
					{slip.code.map(({ width, color }, index) => (
						<i
							// biome-ignore lint/suspicious/noArrayIndexKey: stripes of a barcode, never reordered
							key={index}
							style={{ flexGrow: width, background: color }}
						/>
					))}
				</div>
			</div>
		</div>
	);
}

const Tear = () => <div className="paper-rule my-4" />;

const barStyle = ({ height }: SlipBar) => vars({ "--tall": height });

function WeekBars({ slip }: { slip: PeriodView["slip"] }) {
	return (
		<div className="relative">
			<SheetLink
				sheet="spent"
				className="insight-hit rounded-field"
				aria-label={`${slip.says}. See every week`}
			/>
			<div
				className="bars h-28"
				style={vars({ "--labels": "40px" })}
				aria-hidden="true"
			>
				{slip.bars.map((bar) => (
					<div
						key={bar.label}
						data-top={bar.isTop || undefined}
						data-later={bar.isLater || undefined}
						style={barStyle(bar)}
					>
						<span>{bar.value}</span>
						<i />
						<span>{bar.label}</span>
					</div>
				))}
			</div>
		</div>
	);
}

/** A year's months are the way into them. */
function MonthBars({ bars }: { bars: SlipBar[] }) {
	return (
		<div className="bars -mx-2 h-28 gap-0" style={vars({ "--labels": "20px" })}>
			{bars.map((bar) => {
				const drawing = (
					<>
						<i />
						<span aria-hidden="true">{bar.label}</span>
						<span className="sr-only">{bar.says}</span>
					</>
				);
				const look = {
					"data-top": bar.isTop || undefined,
					"data-later": bar.isLater || undefined,
					style: barStyle(bar),
				};
				return bar.period ? (
					<Link
						key={bar.says}
						{...look}
						to={`?period=${bar.period}`}
						replace
						className="press-ink rounded-field px-px"
					>
						{drawing}
					</Link>
				) : (
					<div key={bar.says} {...look} className="px-px opacity-55">
						{drawing}
					</div>
				);
			})}
		</div>
	);
}
