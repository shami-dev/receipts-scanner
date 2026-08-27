/**
 * The two OpenAI call-time params the bench varies — `reasoning.effort` and
 * `text.verbosity` — as one canonical pair of literal unions.
 *
 * They used to be spelled out separately in `cli/run-args.ts`,
 * `adapters/types.ts` and `manifest.ts`; adding `"high"` to the effort axis
 * meant editing three files that had no way to disagree loudly, and
 * `results/reasoning-effort.md` records that it did. They live here rather
 * than in any of those three because `routing.ts` needs them too and must
 * not import from `cli/` — `cli/run-args.ts` already imports `routing.ts`,
 * so the arrow only points one way from this module outward.
 */

export const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export const VERBOSITY_LEVELS = ["low", "medium", "high"] as const;
export type Verbosity = (typeof VERBOSITY_LEVELS)[number];
