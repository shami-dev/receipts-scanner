import type { ReactNode } from "react";

/**
 * The sticky bar under the selection list: a headline + detail on the left, the
 * Scan button on the right.
 *
 * The scan allowance is not repeated here — the navbar `QuotaChip` shows the
 * same "N of M scans left today" from every page, and a second copy a few
 * pixels away read as a bug.
 *
 * The button label comes from one `state` prop plus `readyCount` — four labels
 * across three phases, not an enabled/disabled boolean. Wiring passes a real
 * submit handler; the gallery passes `onScan`.
 */
type ScanState = "idle" | "uploading" | "scanning";

interface BatchFooterProps {
	state: ScanState;
	readyCount: number;
	headline: ReactNode;
	detail: ReactNode;
	onScan?: () => void;
	disabled?: boolean;
}

function scanLabel(state: ScanState, readyCount: number): string {
	if (state === "uploading") return "Uploading receipts…";
	if (state === "scanning") return "Scanning receipts…";
	return readyCount === 1 ? "Scan receipt" : `Scan ${readyCount} receipts`;
}

export function BatchFooter({
	state,
	readyCount,
	headline,
	detail,
	onScan,
	disabled,
}: BatchFooterProps) {
	const busy = state !== "idle";

	return (
		<div className="flex flex-wrap items-center justify-between gap-6 rounded-box border border-base-300 bg-base-200/60 px-5 py-4">
			<div className="text-sm">
				<p className="font-medium">{headline}</p>
				<p className="mt-0.5 text-xs text-base-content/70">{detail}</p>
			</div>
			<div className="flex items-center gap-4">
				<button
					type="button"
					className="btn btn-primary"
					disabled={disabled || busy || readyCount === 0}
					onClick={onScan}
				>
					{busy && <span className="loading loading-spinner loading-sm" />}
					{scanLabel(state, readyCount)}
				</button>
			</div>
		</div>
	);
}
