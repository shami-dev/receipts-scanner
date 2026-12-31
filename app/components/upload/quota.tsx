import type { ReactNode } from "react";

/** The one place the "N of M scans left today" wording lives. */
export function scansLeftLabel(remaining: number, limit: number): string {
	return `${remaining} of ${limit} scans left today`;
}

function Fact({
	label,
	value,
	sub,
	children,
}: {
	label: string;
	value: ReactNode;
	sub?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<div>
			<p className="font-mono text-xs uppercase tracking-wide text-base-content/70">
				{label}
			</p>
			<p className="mt-1 text-sm font-medium">{value}</p>
			{children}
			{sub && <p className="mt-1 text-xs text-base-content/70">{sub}</p>}
		</div>
	);
}

/**
 * The three-column used / resets / charged block on the quota-exhausted screen.
 * Every fact gets equal weight, and "charged" always says nothing was — quota
 * is claimed for a whole batch or not at all, and never refunded.
 */
export function QuotaFacts({
	used,
	limit,
	resetLabel,
	resetSub,
	chargedSub,
}: {
	used: number;
	limit: number;
	resetLabel: string;
	resetSub?: ReactNode;
	chargedSub?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center gap-x-10 gap-y-4 rounded-box border border-hairline bg-base-100 px-5 py-4">
			<Fact label="Scans used today" value={`${used} of ${limit}`}>
				<progress className="progress mt-2 w-56" value={used} max={limit} />
			</Fact>
			<Fact label="Limit resets" value={resetLabel} sub={resetSub} />
			<Fact
				label="Charged for this attempt"
				value="Nothing — 0 scans"
				sub={chargedSub}
			/>
		</div>
	);
}
