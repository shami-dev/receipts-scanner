import type { ReactNode } from "react";

/** The one place the "N of M scans left today" wording lives. */
export function scansLeftLabel(remaining: number, limit: number): string {
	return `${remaining} of ${limit} scans left today`;
}

/**
 * The same figures for a nav that has no room for the sentence — about 86px
 * against the full label's 195px, measured at the 13px mono the chip uses.
 * It keeps the word "scans" because a bare "50/50" in the corner of a navbar
 * names no unit and reads as decoration.
 */
export function scansLeftShortLabel(remaining: number, limit: number): string {
	return `${remaining}/${limit} scans`;
}

/**
 * The navbar quota chip. `consumeDailyQuota` already returns `remaining`; today
 * nothing reads it, so an exhausted limit renders as a generic error. This is
 * where it becomes visible.
 *
 * It is the only place the allowance appears while uploading — the batch footer
 * dropped its copy precisely because this exists — so it must survive every
 * width rather than being hidden on small screens. Below `md` it shows the
 * short form — the full sentence needs ~650px of nav before it stops forcing a
 * second row — but that sentence stays in the accessibility tree at every
 * width, so what a screen reader announces never changes.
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
			<span className="sr-only md:not-sr-only">
				{scansLeftLabel(remaining, limit)}
			</span>
			<span aria-hidden="true" className="md:hidden">
				{scansLeftShortLabel(remaining, limit)}
			</span>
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
