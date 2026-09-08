/**
 * Whether a scan is a purchase receipt at all, or a coupon / information slip
 * printed on the same paper.
 *
 * Pass 2 (`app/lib/openai.server.ts`) judges this — `isPurchase` is one of its
 * receipt-level outputs, alongside `receiptKind` and `pantryRelevant`. It sees
 * the store name and every `rawName` Pass 1 read, which is the whole evidence
 * the call needs: a slip whose "items" are `VÁ AOS AÇORES` and `15% DESCONTO`
 * is not a shopping trip.
 *
 * Pass 1's own prompt cannot make this call — it is frozen and hash-versioned
 * (shared with the bench), its first rule is "read only what is printed, never
 * infer", and its `items` array is `.min(1)`, so a promotional slip always
 * comes back with at least one hallucinated line. The judgement is pure
 * inference and belongs in the app-only pass.
 *
 * Acted on two ways, by the two functions below:
 *
 * - **Hard refuse at ingest** when `isPurchase` is false *and* nothing was paid
 *   — `shouldRefuseAsNonPurchase`. The scan never becomes a review, the same
 *   outcome a non-EUR receipt gets today.
 * - **Review-time cue** for every other `isPurchase: false` — a `gpt-4o-mini`
 *   misread on a genuine receipt that reconciles to a real total must not be
 *   silently thrown away, so that case falls through to a dismissible warning
 *   on the review screen instead.
 *
 * Deliberately not a reconciliation oracle and not in `canonicalReceiptSchema`
 * — this has nothing to do with extraction-accuracy scoring, the same reason
 * `review-date-plausibility.ts` stays a small independent check.
 */

/**
 * Shown to the user when a scan is refused at ingest. `ingestReceiptFile`
 * matches on this exact string to pick the "replace the file" affordance, the
 * same way it special-cases `FILE_TOO_LARGE_MESSAGE`.
 */
export const NON_RECEIPT_MESSAGE =
	"This looks like a coupon or information slip, not a purchase receipt. Try a photo of an itemised receipt.";

/**
 * Whether a scan should be refused outright rather than turned into a review.
 *
 * Only when Pass 2's "not a purchase" verdict is corroborated by nothing having
 * been paid: a promotional or informational slip prints no total, so Pass 1
 * reads `totalPaidCents: 0`. A real receipt with a real amount paid is never
 * refused here — if Pass 2 is wrong about one, it still reaches review, where
 * the cue is dismissible. The two ways this can be wrong are not symmetric:
 * missing a slip costs one wasted extraction, wrongly refusing a real receipt
 * strands it behind a "replace the file" button that a retry cannot clear.
 *
 * A genuinely comped basket — goods acquired, `totalPaidCents: 0` — is
 * `isPurchase: true` from Pass 2 (goods *were* bought), so it is not caught by
 * this either.
 */
export function shouldRefuseAsNonPurchase(args: {
	isPurchase: boolean;
	totalPaidCents: number;
}): boolean {
	return !args.isPurchase && args.totalPaidCents === 0;
}
