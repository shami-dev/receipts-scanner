import { and, eq, lt, sql } from "drizzle-orm";
import { db, schema } from "../../db";

const { dailyUsage } = schema;

/**
 * Per-user daily caps on the operations that spend money.
 *
 * Both `/upload` and `/api/check-duplicate` are reachable by any authenticated
 * user in a loop: the first spends OpenAI tokens and Cloudinary storage, the
 * second an Admin API call per request. Nothing else bounds them, so the bill
 * is bounded here.
 *
 * The counter is a `daily_usage` row, not a bucket in memory — under
 * `vercelPreset()` the next request usually lands on a different lambda, so
 * process state would cap nothing at all (the lesson the pending-receipt
 * handoff already taught).
 */

export const DAILY_LIMITS = {
	/** Extractions. Far above real use; low enough to cap a runaway loop. */
	receipt_upload: 20,
	/**
	 * Duplicate checks. Higher than the upload cap because the client runs one
	 * before every upload attempt, and a rejected duplicate does not consume an
	 * upload.
	 */
	duplicate_check: 60,
} as const;

export type UsageKind = keyof typeof DAILY_LIMITS;

export type QuotaResult =
	| { allowed: true; remaining: number }
	| { allowed: false; limit: number; resetAt: Date };

/** The UTC calendar day of `now`, as the `YYYY-MM-DD` the column stores. */
export function utcDay(now: Date): string {
	return now.toISOString().slice(0, 10);
}

/** Midnight UTC after `now` — when the day's counters stop applying. */
export function nextUtcMidnight(now: Date): Date {
	const next = new Date(now);
	next.setUTCHours(24, 0, 0, 0);
	return next;
}

/**
 * Counts one use of `kind` against today's cap, and reports whether it fit.
 *
 * The insert and the limit test are one statement on purpose. Reading the
 * count and then writing it back would let two concurrent uploads — the exact
 * shape of the abuse this guards against — both read the same value and both
 * pass. SQLite applies `ON CONFLICT DO UPDATE ... WHERE` atomically, so a row
 * comes back only when the increment actually happened.
 */
export async function consumeDailyQuota(
	userId: string,
	kind: UsageKind,
	now: Date = new Date(),
): Promise<QuotaResult> {
	const limit = DAILY_LIMITS[kind];
	const day = utcDay(now);

	await sweepStaleDays(userId, day);

	const [row] = await db
		.insert(dailyUsage)
		.values({ userId, day, kind, count: 1 })
		.onConflictDoUpdate({
			target: [dailyUsage.userId, dailyUsage.day, dailyUsage.kind],
			set: { count: sql`${dailyUsage.count} + 1` },
			setWhere: lt(dailyUsage.count, limit),
		})
		.returning({ count: dailyUsage.count });

	// No row means the `setWhere` rejected the update: the cap is already spent.
	if (!row) {
		return { allowed: false, limit, resetAt: nextUtcMidnight(now) };
	}

	return { allowed: true, remaining: Math.max(0, limit - row.count) };
}

/**
 * Drops this user's rows from earlier days.
 *
 * Scoped to one user like every other query here, and run on the path that
 * creates the rows, so the table stays at one row per active kind per user
 * without a scheduled job. Yesterday's row is never read — `day` is part of
 * the key — so this is housekeeping, not correctness.
 */
async function sweepStaleDays(userId: string, today: string): Promise<void> {
	await db
		.delete(dailyUsage)
		.where(and(eq(dailyUsage.userId, userId), lt(dailyUsage.day, today)));
}

/** How long until `resetAt`, in words a user can act on. */
function timeUntil(resetAt: Date, now: Date): string {
	const hours = Math.ceil((resetAt.getTime() - now.getTime()) / 3_600_000);
	if (hours <= 1) return "in under an hour";
	return `in about ${hours} hours`;
}

/**
 * The message a rejected request shows. Says what the limit is and when it
 * lifts, because "try again later" with no horizon reads like a bug.
 */
export function dailyLimitMessage(
	result: Extract<QuotaResult, { allowed: false }>,
	kind: UsageKind,
	now: Date = new Date(),
): string {
	const noun = kind === "receipt_upload" ? "receipts" : "receipt checks";
	return `You have reached today's limit of ${result.limit} ${noun}. Please try again ${timeUntil(result.resetAt, now)}.`;
}
