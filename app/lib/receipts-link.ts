import { toDateParam } from "~/lib/date-range";

/**
 * The dashboard's selected period, in the shape its own `?range=`/`?from=`/
 * `?to=` params already take — the same three fields `resolveDateRange` reads.
 * A dashboard panel's link to `/receipts` carries these through unresolved,
 * so `/receipts` re-resolves the period itself rather than trusting a
 * pre-computed window across routes.
 */
export interface DashboardPeriod {
	rangeParam: string;
	customFrom: string;
	customTo: string;
}

function periodParams({
	rangeParam,
	customFrom,
	customTo,
}: DashboardPeriod): URLSearchParams {
	const params = new URLSearchParams({ range: rangeParam });
	if (rangeParam === "custom") {
		params.set("from", customFrom);
		params.set("to", customTo);
	}
	return params;
}

/** "Where you shopped" row → `/receipts` filtered to that chain (or lone store), keeping the dashboard's period. */
export function receiptsHrefForStore(
	chainName: string,
	period: DashboardPeriod,
): string {
	const params = periodParams(period);
	params.set("chain", chainName);
	return `/receipts?${params}`;
}

/** "By subcategory" expanded row → `/receipts` filtered to that product type, keeping the dashboard's period. */
export function receiptsHrefForProductType(
	productTypeId: string,
	period: DashboardPeriod,
): string {
	const params = periodParams(period);
	params.set("productType", productTypeId);
	return `/receipts?${params}`;
}

/** "By month" column → `/receipts` scoped to exactly that month or quarter, overriding whatever period the dashboard had selected. */
export function receiptsHrefForRange(from: Date, to: Date): string {
	const params = new URLSearchParams({
		range: "custom",
		from: toDateParam(from),
		to: toDateParam(to),
	});
	return `/receipts?${params}`;
}
