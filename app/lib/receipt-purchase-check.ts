/**
 * Whether a scan is a purchase receipt at all, or a coupon / information slip
 * printed on the same paper.
 *
 * Pass 2 (`app/lib/openai.server.ts`) judges this — `isPurchase` is its one
 * receipt-level output, alongside the per-line classifications. It sees the
 * store name and every `rawName` Pass 1 read, which is the whole evidence the
 * call needs: a slip whose "items" are `VÁ AOS AÇORES` and `15% DESCONTO` is
 * not a shopping trip.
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
 * - **Review-time cue** for every other `isPurchase: false` — a misread of a
 *   genuine receipt that reconciles to a real total must not be silently
 *   thrown away, so that case falls through to a dismissible warning on the
 *   review screen instead.
 *
 * Deliberately not a reconciliation oracle and not in `canonicalReceiptSchema`
 * — this has nothing to do with extraction-accuracy scoring, the same reason
 * `review-date-plausibility.ts` stays a small independent check.
 */

/**
 * Shown to the user when a scan is refused at ingest.
 *
 * It no longer has to say "not a purchase receipt": in a batch it sits under a
 * "Not a receipt" badge, which carries the verdict. What is left is the part
 * the badge cannot say — which kind of slip this looks like, and what to
 * photograph instead. Both are still needed, because a single-file upload is
 * refused with this sentence alone, in an alert with no badge beside it.
 */
export const NON_RECEIPT_MESSAGE =
	"This looks like a coupon or information slip. Try a photo of an itemised receipt.";

/**
 * The refusal itself, thrown where the judgement is made (`openai.server.ts`)
 * and recognised at ingest by its type.
 *
 * A class rather than a sentinel message: `ingestReceiptFile` used to compare
 * the caught error's text against {@link NON_RECEIPT_MESSAGE} to tell this
 * refusal from a transient model error, which quietly made the copy above
 * load-bearing — editing a user-facing sentence would have demoted the
 * refusal to "Scan failed, try again", for a retry that cannot ever succeed.
 */
export class NonPurchaseError extends Error {
	constructor() {
		super(NON_RECEIPT_MESSAGE);
		this.name = "NonPurchaseError";
	}
}

/**
 * Whether a scan should be refused outright rather than turned into a review.
 *
 * Only when Pass 2's "not a purchase" verdict is corroborated by nothing having
 * been charged, card balance included: a promotional or informational slip prints no total, so Pass 1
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
	chargedCents: number;
}): boolean {
	return !args.isPurchase && args.chargedCents === 0;
}
