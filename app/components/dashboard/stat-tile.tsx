import type { ReactNode } from "react";

/**
 * One KPI in the dashboard's three-tile row: a mono uppercase label, a
 * display-size value, and a muted sub-line.
 *
 * The value is deliberately sans, not mono — equal-width digits read loose at
 * 33px. Mono stays on the label and the small aligned numbers elsewhere, where
 * tabular figures actually help.
 */
interface StatTileProps {
	label: string;
	value: ReactNode;
	sub?: ReactNode;
}

export function StatTile({ label, value, sub }: StatTileProps) {
	return (
		<div className="flex flex-col gap-1 rounded-box border border-base-300 px-5 py-4">
			<span className="font-mono text-2xs uppercase tracking-wide text-base-content/55">
				{label}
			</span>
			<span className="font-semibold text-3xl tracking-tight">{value}</span>
			{sub && <span className="text-base-content/65 text-xs">{sub}</span>}
		</div>
	);
}
