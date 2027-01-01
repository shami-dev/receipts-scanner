import { useEffect } from "react";
import { useFetcher } from "react-router";
import type { PriceBook } from "~/lib/prices/types";
import type { clientLoader } from "~/routes/resources.prices";

const PRICES = "/resources/prices";

/**
 * The price book on a page that doesn't come with it: loaded the first time it
 * is needed, and kept.
 */
export function usePriceBook(isNeeded: boolean): {
	book: PriceBook | null;
	hasFailed: boolean;
	retry: () => void;
} {
	const { data, state, load } = useFetcher<typeof clientLoader>();
	const isMissing = data === undefined && state === "idle";
	useEffect(() => {
		if (isNeeded && isMissing) load(PRICES);
	}, [isNeeded, isMissing, load]);
	return {
		book: data?.book ?? null,
		hasFailed: data?.book === null && state === "idle",
		retry: () => {
			load(PRICES);
		},
	};
}
