import { createContext, useContext } from "react";

/** The ways to pick files: a phone has three, a computer one for all. */
export type PickKind = "camera" | "photos" | "pdfs" | "files";

/**
 * What a page may ask of the frame around it: to open the menu for adding
 * receipts, straight at its email view if need be, or a picker without it.
 */
interface ShellActions {
	/** Absent in the demo, which nothing can be added to. */
	addReceipts?: () => void;
	/** Opens a file picker at once. Absent in the demo, too. */
	pick?: (kind: PickKind) => void;
	/** Absent where this deployment takes no email, too. */
	forwardByEmail?: () => void;
}

const ShellActionsContext = createContext<ShellActions>({});

export const ShellActionsProvider = ShellActionsContext.Provider;

export const useShellActions = (): ShellActions =>
	useContext(ShellActionsContext);
