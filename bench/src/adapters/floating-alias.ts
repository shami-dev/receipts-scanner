/**
 * Clean-experiment rule: the runner refuses a floating model alias (`gpt-4o`,
 * `*-latest`) unless `--allow-floating` is passed. A floating alias silently
 * re-points to a new snapshot underneath you, which is exactly what makes
 * `app/lib/openai.server.ts`'s pinned-to-`gpt-4o` measurement unreproducible
 * today (see the bench plan). A model id is "pinned" here only when it ends
 * in an explicit `YYYY-MM-DD` snapshot date — anything else, including a
 * dateless variant like `o4-mini`, is treated as floating.
 */

const DATED_SNAPSHOT = /-\d{4}-\d{2}-\d{2}$/;

export function isFloatingAlias(model: string): boolean {
	return !DATED_SNAPSHOT.test(model);
}
