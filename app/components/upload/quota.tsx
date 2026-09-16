import type { ReactNode } from "react";

/** The one place the "N of M scans left today" wording lives. */
export function scansLeftLabel(remaining: number, limit: number): string {
	return `${remaining} of ${limit} scans left today`;
}

/**
 * The navbar quota chip. `consumeDailyQuota` already returns `remaining`; today
 * nothing reads it, so an exhausted limit renders as a generic error. This is
 * where it becomes visible.
 *
 * It is the only place the allowance appears while uploading — the batch
 * footer dropped its copy precisely because this exists. It only renders at
 * `md`+ (the nav hides it below that, where the same figure lives in the
 * profile menu instead), so there's room for the full sentence at every width
 * it actually appears.
 */
export function QuotaChip({
	remaining,
	limit,
}: {
	remaining: number;
	limit: number;
}) {
	return (
		<span className="whitespace-nowrap font-mono text-xs text-base-content/70">
			{scansLeftLabel(remaining, limit)}
		</span>
	);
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
	chargedLabel = "Nothing — 0 scans",
	chargedSub,
}: {
	used: number;
	limit: number;
	resetLabel: string;
	resetSub?: ReactNode;
	chargedLabel?: string;
	chargedSub?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center gap-x-10 gap-y-4 rounded-box border border-hairline bg-base-100 px-5 py-4">
			<Fact label="Scans used today" value={`${used} of ${limit}`}>
				<progress
					className="progress progress-warning mt-2 w-56"
					value={used}
					max={limit}
				/>
			</Fact>
			<Fact label="Limit resets" value={resetLabel} sub={resetSub} />
			<Fact
				label="Charged for this attempt"
				value={chargedLabel}
				sub={chargedSub}
			/>
		</div>
	);
}
