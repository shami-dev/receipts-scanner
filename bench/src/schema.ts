/**
 * The gold-corpus schemas, layered on the canonical extraction contract.
 *
 * That contract — `canonicalReceiptSchema` and the line schema under it — is
 * app code (`app/lib/extraction-schema.ts`) and is re-exported here so the
 * ~30 bench modules that already import it from `./schema` keep working. It
 * moved there in `feat/app-adopt-winning-extractor`: the app runs the config
 * the bench picked, so both have to validate against one schema rather than
 * two that a comment asks a human to keep in sync.
 *
 * What stays here is what only the corpus has: how a source file was
 * captured, how a receipt is stratified, and the shape of a gold file.
 */

import { z } from "zod";
import { canonicalReceiptSchema } from "../../app/lib/extraction-schema";

export {
	type CanonicalLine,
	type CanonicalReceipt,
	canonicalLineSchema,
	canonicalReceiptSchema,
	UNITS,
} from "../../app/lib/extraction-schema";

/**
 * How the source file was captured. Closed on purpose: prep.ts switches on
 * this exhaustively, so a fifth value should fail loudly here rather than
 * silently falling through prep.
 */
export const CAPTURE_KINDS = [
	"photo",
	"app-share",
	"app-export",
	"email-pdf",
] as const;

/**
 * A receipt's `strata` array must contain exactly one of these — see
 * `LENGTH_STRATA` usage in split.ts, which stratifies dev/test by this axis.
 */
export const LENGTH_STRATA = [
	"single-item",
	"short",
	"medium",
	"long",
] as const;

export const goldSourceSchema = z
	.object({
		file: z.string().min(1),
		capture: z.enum(CAPTURE_KINDS),
		hasTextLayer: z.boolean(),
		transcribedBy: z.string().min(1),
	})
	.strict();

export const goldFileSchema = z
	.object({
		id: z.string().regex(/^\d{4}-\d{2}-\d{2}_[a-z0-9-]+_\d{3}$/),
		source: goldSourceSchema,
		strata: z.array(z.string().min(1)).min(1),
		truth: canonicalReceiptSchema,
		notes: z.string().min(1),
	})
	.strict()
	.superRefine((gold, ctx) => {
		const lengthStrata = gold.strata.filter((s) =>
			(LENGTH_STRATA as readonly string[]).includes(s),
		);
		if (lengthStrata.length !== 1) {
			ctx.addIssue({
				code: "custom",
				path: ["strata"],
				message: `strata must contain exactly one of ${LENGTH_STRATA.join(", ")}, found: ${lengthStrata.join(", ") || "none"}`,
			});
		}
	});

export type GoldSource = z.infer<typeof goldSourceSchema>;
export type GoldFile = z.infer<typeof goldFileSchema>;
