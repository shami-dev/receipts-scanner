import { useCallback, useState } from "react";

/**
 * The questions about a receipt that were answered on this visit, by their key
 * (`review-questions.ts`). A key says what the question was about, so an edit
 * that raises a new one is asked about again. Nothing here is saved: the
 * answers are only about whether to keep asking.
 *
 * `settled` are the keys of the ones answered before.
 */
export function useAnswers(settled: readonly string[] = []) {
	const [answered, setAnswered] = useState<ReadonlySet<string>>(
		() => new Set(settled),
	);
	const answer = useCallback(
		(key: string) => setAnswered((before) => new Set(before).add(key)),
		[],
	);
	return { answered, answer };
}

export type ReviewAnswers = ReturnType<typeof useAnswers>;
