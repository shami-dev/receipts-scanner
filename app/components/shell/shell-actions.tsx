import { createContext, useContext } from "react";

/**
 * What a page may ask of the frame around it: to open the menu for adding
 * receipts, straight at its email view if need be.
 */
interface ShellActions {
	/** Absent in the demo, which nothing can be added to. */
	addReceipts?: () => void;
	/** Absent where this deployment takes no email, too. */
	forwardByEmail?: () => void;
}

const ShellActionsContext = createContext<ShellActions>({});

export const ShellActionsProvider = ShellActionsContext.Provider;

export const useShellActions = (): ShellActions =>
	useContext(ShellActionsContext);
