import { useSyncExternalStore } from "react";

const never = () => () => undefined;

/** False on the server and for the first render over its HTML, then true. */
export const useHydrated = (): boolean =>
	useSyncExternalStore(
		never,
		() => true,
		() => false,
	);
