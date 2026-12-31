import type { ReactNode } from "react";

/** Wider than any slip: the torn edge is cropped to the paper, never scaled. */
const EDGE_WIDTH = 800;
const TOOTH = 8;
const TEETH = Array.from(
	{ length: EDGE_WIDTH / TOOTH },
	(_, i) => `L${i * TOOTH + TOOTH / 2} 0L${(i + 1) * TOOTH} 6`,
).join("");
/** The last row of pixels is solid and tucks under the paper, so no seam shows. */
const EDGE_PATH = `M0 6${TEETH}V7H0Z`;

function TornEdge({ bottom = false }: { bottom?: boolean }) {
	return (
		<svg
			aria-hidden="true"
			viewBox={`0 0 ${EDGE_WIDTH} 7`}
			preserveAspectRatio="xMidYMin slice"
			className={`block h-[7px] w-full fill-slip-paper ${bottom ? "-mt-px -scale-y-100" : "-mb-px"}`}
		>
			<path d={EDGE_PATH} />
		</svg>
	);
}

/**
 * A sheet of till paper: torn at both ends, printed in mono, lifted off a
 * tinted ground (`bg-slip-ground`) by a soft shadow. White in winter, lifted
 * dark paper at night — see `--slip-*` in `app.css`. Text on it is
 * `text-slip-ink` (inherited) or `text-slip-muted`; `SlipRule` divides it.
 */
export function ReceiptSlip({
	label,
	className = "",
	children,
}: {
	/** Names the slip for a screen reader. */
	label: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<article
			aria-label={label}
			className={`w-full max-w-108 drop-shadow-slip ${className}`}
		>
			<TornEdge />
			<div className="bg-slip-paper p-5 font-mono text-slip-ink text-sm tabular-nums sm:p-7">
				{children}
			</div>
			<TornEdge bottom />
		</article>
	);
}

/** The dashed line between two parts of a slip. */
export function SlipRule() {
	return <div aria-hidden="true" className="slip-rule my-4" />;
}
