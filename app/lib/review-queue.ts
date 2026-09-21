/**
 * The review that follows `currentToken` in To review order, or `null` when no
 * other review is waiting.
 *
 * `queue` is the user's pending reviews in the order `/to-review` lists them
 * (`listPendingReceipts`, oldest first). The next one after the current is
 * preferred; when none follow, it wraps to the earliest one before it, so a
 * receipt skipped earlier is picked back up rather than stranded once the end
 * of the list is reached.
 *
 * `currentToken` may be missing from `queue` — a review is read *after* it was
 * saved or discarded — so the caller passes the queue as it was before that,
 * and the finished token is never returned.
 */
export function nextInQueue(
	queue: readonly string[],
	currentToken: string,
): string | null {
	const index = queue.indexOf(currentToken);
	if (index === -1) return queue[0] ?? null;
	return queue[index + 1] ?? (index > 0 ? queue[0] : null);
}
