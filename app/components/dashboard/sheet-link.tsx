import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useHydrated } from "~/components/use-hydrated";

/**
 * A sheet is part of the address: `#see-meat` over the page it belongs to. So
 * the phone's back gesture closes it, and going back from a receipt opened out
 * of a list lands on that list again.
 *
 * `#see-…` matches no element, so nothing scrolls to it, and `onlyHashChanges`
 * keeps the page from reloading for it.
 */
const PREFIX = "#see-";

/** How many sheets are open one over the other, kept with the history entry. */
interface SheetState {
	sheetDepth?: number;
}

const depthOf = (state: unknown): number =>
	(state as SheetState | null)?.sheetDepth ?? 0;

export function SheetLink({
	sheet,
	...props
}: {
	sheet: string;
	className?: string;
	"aria-label"?: string;
	children?: ReactNode;
}) {
	const { search, state } = useLocation();
	return (
		<Link
			{...props}
			to={{ search, hash: `${PREFIX}${sheet}` }}
			state={{ sheetDepth: depthOf(state) + 1 } satisfies SheetState}
			preventScrollReset
			aria-haspopup="dialog"
		/>
	);
}

/** The open sheet, or null. Always null until the page's script runs: the
 * server never sees what follows the `#`. */
export function useOpenSheet(): {
	sheet: string | null;
	close: () => void;
	back?: () => void;
} {
	const { hash, search, state } = useLocation();
	const navigate = useNavigate();
	const isHydrated = useHydrated();
	const depth = depthOf(state);
	return {
		sheet:
			isHydrated && hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : null,
		close: () => {
			if (depth > 0) navigate(-depth);
			// Opened by its address, with no page before it to go back to.
			else navigate({ search }, { replace: true, preventScrollReset: true });
		},
		back: depth > 1 ? () => navigate(-1) : undefined,
	};
}
