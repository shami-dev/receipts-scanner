import { describeCount } from "~/lib/format";

/**
 * What arrived by email since the user was last told: reviews ready to open,
 * and emails that produced nothing to review. `latestAt` (Unix seconds) is
 * the newest of them — dismissing the notice marks everything up to it seen,
 * so a receipt landing while the notice is up still gets its own.
 */
export type EmailArrivals = {
	ready: number;
	attention: number;
	latestAt: number;
};

/** The notice's data, or null when nothing new has arrived. */
export function emailArrivalsFrom(
	ready: { count: number; latestAt: Date | null },
	failedReceivedAt: readonly Date[],
): EmailArrivals | null {
	const times = failedReceivedAt.map((at) => at.getTime());
	if (ready.latestAt) times.push(ready.latestAt.getTime());
	if (times.length === 0) return null;
	return {
		ready: ready.count,
		attention: failedReceivedAt.length,
		latestAt: Math.floor(Math.max(...times) / 1000),
	};
}

/** "2 receipts from your email are ready to review." and the like. */
export function describeEmailArrivals({
	ready,
	attention,
}: EmailArrivals): string {
	const readyPart =
		ready > 0
			? `${describeCount(ready, "receipt")} from your email ${ready === 1 ? "is" : "are"} ready to review`
			: null;
	const attentionPart =
		attention > 0
			? `${describeCount(attention, "email")} ${attention === 1 ? "needs" : "need"} attention`
			: null;
	if (readyPart && attentionPart) return `${readyPart}, and ${attentionPart}.`;
	return `${readyPart ?? attentionPart}.`;
}

/**
 * Marks arrivals up to `seenAt` (Unix seconds) as told, via
 * `resources/email-seen`. A plain `fetch`, not a fetcher: a fetcher's failed
 * submission (a phone just back online) swaps the page for the error screen,
 * and its revalidation would reload every loader for a cookie no page reads.
 * Resolves to whether it worked.
 */
export async function postEmailSeen(seenAt: number): Promise<boolean> {
	try {
		const response = await fetch("/resources/email-seen", {
			method: "POST",
			body: new URLSearchParams({ seenAt: String(seenAt) }),
		});
		return response.ok;
	} catch {
		return false;
	}
}
