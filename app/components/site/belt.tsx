import type { ReactNode } from "react";

/**
 * Drawings that stand on a belt, over the metal bar that the page's papers come
 * out of. `step` moves them on by one.
 */
export function Belt({
	step = 0,
	children,
}: {
	step?: number;
	children: ReactNode;
}) {
	return (
		<div aria-hidden className="belt">
			<div style={{ translate: `${step * -58}px 0` }}>{children}</div>
			<i className="metal-bar" />
		</div>
	);
}
