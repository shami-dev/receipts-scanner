/**
 * Clean-experiment rule: the runner refuses a floating model alias (`gpt-4o`,
 * `*-latest`) unless `--allow-floating` is passed. A floating alias silently
 * re-points to a new snapshot underneath you, which is exactly what makes
 * `app/lib/openai.server.ts`'s pinned-to-`gpt-4o` measurement unreproducible
 * today (see the bench plan). A model id is "pinned" here only when it ends
 * in an explicit snapshot date — anything else, including a dateless variant
 * like `o4-mini`, is treated as floating.
 *
 * Two date shapes, because the providers disagree: OpenAI pins as
 * `gpt-4o-2024-11-20` and Anthropic as `claude-opus-4-1-20250805`. Both are
 * equally pinned; only the punctuation differs.
 *
 * The snapshot-date rule is the *default*, not the only one: a doc parser
 * versions its behaviour by service API version (Azure) or does not expose a
 * version at all (Textract), so `ExtractionAdapter.unpinnedReason` can
 * replace it. `unpinnedReason()` below is the single place `cli/run.ts` asks,
 * so no caller has to know which rule applies to which adapter.
 */

import type { ExtractionAdapter } from "./types";

const DASHED_SNAPSHOT = /-\d{4}-\d{2}-\d{2}$/;
const COMPACT_SNAPSHOT = /-\d{8}$/;

export function isFloatingAlias(model: string): boolean {
	return !DASHED_SNAPSHOT.test(model) && !COMPACT_SNAPSHOT.test(model);
}

/**
 * Why `model` is not reproducibly pinned for `adapter`, or `null` when it is.
 * The returned string is shown to the user as the reason `bench run` refuses
 * the config without `--allow-floating`.
 */
export function unpinnedReason(
	adapter: ExtractionAdapter,
	model: string,
): string | null {
	if (adapter.unpinnedReason) return adapter.unpinnedReason(model);
	return isFloatingAlias(model)
		? `"${model}" looks like a floating alias (no dated snapshot suffix) — it silently re-points to a new snapshot underneath you`
		: null;
}
