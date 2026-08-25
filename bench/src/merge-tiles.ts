/**
 * Merges the per-tile `AdapterResult`s the `tiled` prep produces into one
 * result the rest of the pipeline (artifacts, scoring, cost reporting)
 * treats exactly like a single-call extraction.
 *
 * Every tile is a genuinely separate provider call — billed, latency-
 * bearing — so usage and latency are *summed*, not averaged: that is the
 * real cost of the strategy, and `results/*.md` needs the honest number to
 * compare `tiled` against `raw` on accuracy-per-euro, not just accuracy.
 *
 * Receipt-level fields split into two groups by where they print on the
 * page, not by scanning for the first non-null value (every field the
 * canonical schema requires is non-null on every tile — a model with no
 * header in view still has to emit *something* to satisfy the schema, so
 * "first non-null" cannot tell a real read from a guess):
 *
 * - Header fields (`store`, `transactionDate`, `currency`, `receiptKind`,
 *   `pantryRelevant`) come from the *first* tile — the top of the image,
 *   where a receipt's header actually prints.
 * - Total/summary fields (`totalPaidCents` and the optional savings fields)
 *   come from the *last* tile that reports one — the bottom of the image,
 *   where a receipt's summary block actually prints.
 *
 * Lines are concatenated in tile order and de-duplicated across each
 * overlap: a line whose name and net total both closely match a line just
 * kept from the previous tile is the same physical line read twice, not a
 * second item.
 */

import type { AdapterResult, AdapterUsage } from "./adapters/types";
import type { CanonicalLine, CanonicalReceipt } from "./schema";
import { canonicalReceiptSchema } from "./schema";
import type { DiscountConvention } from "./score/fields";
import { netTotalCents } from "./score/fields";
import { nameSimilarity } from "./score/normalize";

/**
 * How many already-kept lines a new tile's line is compared against for a
 * duplicate. Generous relative to how many lines can plausibly sit inside
 * one overlap band — cheap to keep wide since the corpus's longest receipt
 * has well under this many lines total.
 */
const DEDUP_WINDOW = 8;

/** A name this close (`nameSimilarity`'s scale: 1 = exact, 0.95 = tolerated prefix truncation) is treated as the same line, not two similarly-named products. */
const DEDUP_NAME_THRESHOLD = 0.8;

/**
 * Net-total slack allowed between two reads of what is otherwise the same
 * line, scaled to the price rather than fixed: a real dev-split run turned
 * up the same thermal-photo line read twice across a tile overlap at 221 and
 * 254 cents — genuine cross-tile OCR noise on a low-resolution crop, not the
 * few-cent rounding jitter a fixed tolerance would suggest. Mirrors
 * `score/assign.ts`'s `moneySimilarity` shape (a floor plus a fraction of
 * magnitude) for the same reason: no fixed cent value is right across a
 * corpus spanning single-digit-cent and multi-euro lines alike.
 */
const DEDUP_MONEY_TOLERANCE_FRACTION = 0.08;
const DEDUP_MONEY_TOLERANCE_FLOOR_CENTS = 50;

function moneyTolerance(a: number, b: number): number {
	return Math.max(
		DEDUP_MONEY_TOLERANCE_FLOOR_CENTS,
		Math.max(Math.abs(a), Math.abs(b)) * DEDUP_MONEY_TOLERANCE_FRACTION,
	);
}

function sumDefined(
	values: readonly (number | undefined)[],
): number | undefined {
	const defined = values.filter((v): v is number => v !== undefined);
	if (defined.length === 0) return undefined;
	return defined.reduce((a, b) => a + b, 0);
}

/** Merges usage across tiles. `undefined` only when every tile reported no usage at all. */
export function mergeTileUsage(
	usages: readonly (AdapterUsage | undefined)[],
): AdapterUsage | undefined {
	const defined = usages.filter((u): u is AdapterUsage => u !== undefined);
	if (defined.length === 0) return undefined;
	return {
		inputTokens: sumDefined(defined.map((u) => u.inputTokens)),
		outputTokens: sumDefined(defined.map((u) => u.outputTokens)),
		pages: sumDefined(defined.map((u) => u.pages)),
		costUsd: sumDefined(defined.map((u) => u.costUsd)),
	};
}

function lastDefined<T>(
	items: readonly T[],
	get: (item: T) => number | undefined,
): number | undefined {
	for (let i = items.length - 1; i >= 0; i--) {
		const value = get(items[i]);
		if (value !== undefined) return value;
	}
	return undefined;
}

function isSameLine(
	a: CanonicalLine,
	b: CanonicalLine,
	convention: DiscountConvention,
): boolean {
	if (nameSimilarity(a.rawName, b.rawName) < DEDUP_NAME_THRESHOLD) return false;
	const netA = netTotalCents(a, convention);
	const netB = netTotalCents(b, convention);
	return Math.abs(netA - netB) <= moneyTolerance(netA, netB);
}

/**
 * Concatenates each tile's lines in tile order, dropping a line that
 * closely matches one already kept from a nearby (overlapping) tile.
 */
export function mergeTiledLines(
	tilesLines: readonly (readonly CanonicalLine[])[],
	convention: DiscountConvention,
): CanonicalLine[] {
	const merged: CanonicalLine[] = [];
	for (const lines of tilesLines) {
		for (const line of lines) {
			const windowStart = Math.max(0, merged.length - DEDUP_WINDOW);
			const isDuplicate = merged
				.slice(windowStart)
				.some((kept) => isSameLine(kept, line, convention));
			if (!isDuplicate) merged.push(line);
		}
	}
	return merged;
}

/** Merges receipts read from top-to-bottom tiles of the same source image into one. */
export function mergeTiledReceipts(
	receipts: readonly CanonicalReceipt[],
	convention: DiscountConvention,
): CanonicalReceipt {
	if (receipts.length === 0) {
		throw new Error("mergeTiledReceipts: no receipts to merge");
	}
	const first = receipts[0];
	const last = receipts[receipts.length - 1];

	return canonicalReceiptSchema.parse({
		store: first.store,
		transactionDate: first.transactionDate,
		currency: first.currency,
		receiptKind: first.receiptKind,
		pantryRelevant: first.pantryRelevant,
		totalPaidCents: last.totalPaidCents,
		totalSavingsCents: lastDefined(receipts, (r) => r.totalSavingsCents),
		loyaltySavingsCents: lastDefined(receipts, (r) => r.loyaltySavingsCents),
		reportedSavingsCents: lastDefined(receipts, (r) => r.reportedSavingsCents),
		basketDiscountCents: lastDefined(receipts, (r) => r.basketDiscountCents),
		lineRoundingDeltaCents: lastDefined(
			receipts,
			(r) => r.lineRoundingDeltaCents,
		),
		items: mergeTiledLines(
			receipts.map((r) => r.items),
			convention,
		),
	});
}

/**
 * Merges one adapter's per-tile `AdapterResult`s (in tile order, top to
 * bottom) into a single result. A tile whose call hard-failed contributes
 * nothing but its raw response and usage; the merge only fails outright
 * when every tile did.
 */
export function mergeTiledResults(
	results: readonly AdapterResult[],
	convention: DiscountConvention,
): AdapterResult {
	if (results.length === 0) {
		throw new Error("mergeTiledResults: no tile results to merge");
	}

	const latencyMs = results.reduce((sum, r) => sum + r.latencyMs, 0);
	const usage = mergeTileUsage(results.map((r) => r.usage));
	const raw = results.map((r) => r.raw);

	const succeeded = results.filter(
		(r): r is AdapterResult & { receipt: CanonicalReceipt } =>
			r.receipt !== null,
	);

	if (succeeded.length === 0) {
		const failure = results.find((r) => r.failure)?.failure ?? {
			kind: "transport" as const,
			message: "every tile failed",
		};
		return { raw, receipt: null, failure, usage, latencyMs };
	}

	const receipt = mergeTiledReceipts(
		succeeded.map((r) => r.receipt),
		convention,
	);
	return { raw, receipt, usage, latencyMs };
}
