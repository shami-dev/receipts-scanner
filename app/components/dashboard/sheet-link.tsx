import { type ReactNode, useEffect, useRef } from "react";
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

/** Kept with the history entry of an open sheet. */
interface SheetState {
	/** How many sheets are open one over the other, this one included. */
	sheetDepth?: number;
	/** The first of them was opened by its address, with no page under it. */
	isStart?: boolean;
}

const readState = (state: unknown): SheetState => (state as SheetState) ?? {};
const isSheet = (hash: string): boolean => hash.startsWith(PREFIX);

/** The address of a sheet over this page, and what its history entry keeps. */
function useSheetTarget() {
	const { search, hash, state } = useLocation();
	const { sheetDepth = 0, isStart = isSheet(hash) && sheetDepth === 0 } =
		readState(state);
	const next: SheetState = {
		sheetDepth: (isStart ? Math.max(1, sheetDepth) : sheetDepth) + 1,
		isStart,
	};
	return (sheet: string) => ({
		to: { search, hash: `${PREFIX}${sheet}` },
		state: next,
	});
}

export function SheetLink({
	sheet,
	...props
}: {
	sheet: string;
	className?: string;
	"aria-label"?: string;
	"data-cheaper"?: true;
	children?: ReactNode;
}) {
	const { to, state } = useSheetTarget()(sheet);
	return (
		<Link
			{...props}
			to={to}
			state={state}
			preventScrollReset
			aria-haspopup="dialog"
		/>
	);
}

/** Opens a sheet from something that can't be a link, like a tap on a photo. */
export function useShowSheet(): (sheet: string) => void {
	const navigate = useNavigate();
	const target = useSheetTarget();
	return (sheet) => {
		const { to, state } = target(sheet);
		navigate(to, { state, preventScrollReset: true });
	};
}

/** The open sheet, or null. Always null until the page's script runs: the
 * server never sees what follows the `#`. */
export function useOpenSheet(): {
	sheet: string | null;
	close: () => void;
	back?: () => void;
} {
	const { hash, search, state, key } = useLocation();
	const navigate = useNavigate();
	const isHydrated = useHydrated();
	const { sheetDepth: depth = 0, isStart = depth === 0 } = readState(state);
	// Going back takes a moment, and a second tap would go back twice.
	const isClosing = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the page moved
	useEffect(() => {
		isClosing.current = false;
	}, [key]);
	return {
		sheet: isHydrated && isSheet(hash) ? hash.slice(PREFIX.length) : null,
		close: () => {
			if (isClosing.current) return;
			isClosing.current = true;
			if (!isStart) navigate(-depth);
			else navigate({ search }, { replace: true, preventScrollReset: true });
		},
		back: depth > 1 ? () => navigate(-1) : undefined,
	};
}
