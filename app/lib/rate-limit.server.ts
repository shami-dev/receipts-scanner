import { and, eq, lt, lte, sql } from "drizzle-orm";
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
	/**
	 * Extractions. Far above real use; low enough to cap a runaway loop. Sized
	 * so a physical bag of receipts — around thirty — fits in one sitting now
	 * that five upload at a time, since a cap that stops a genuine session is
	 * doing the wrong job.
	 */
	receipt_upload: 50,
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
 * Counts `count` uses of `kind` against today's cap, and reports whether they
 * fit.
 *
 * The insert and the limit test are one statement on purpose. Reading the
 * count and then writing it back would let two concurrent uploads — the exact
 * shape of the abuse this guards against — both read the same value and both
 * pass. SQLite applies `ON CONFLICT DO UPDATE ... WHERE` atomically, so a row
 * comes back only when the increment actually happened.
 *
 * All `count` slots are claimed in that same statement rather than one call
 * per file. A batch upload extracts N receipts, so charging 1 would be an N×
 * hole in a cap whose whole job is bounding the bill; and claiming them one at
 * a time would let a batch of five run out after four, having already spent
 * the money, with nothing able to refund the difference. Either the whole
 * batch fits or none of it is charged.
 */
export async function consumeDailyQuota(
	userId: string,
	kind: UsageKind,
	{ count = 1, now = new Date() }: { count?: number; now?: Date } = {},
): Promise<QuotaResult> {
	const limit = DAILY_LIMITS[kind];
	const day = utcDay(now);

	// The insert path has no `setWhere` to stop it, so a request for more than
	// the whole day's allowance has to be refused before the statement runs.
	if (count > limit) {
		return { allowed: false, limit, resetAt: nextUtcMidnight(now) };
	}

	await sweepStaleDays(userId, day);

	const [row] = await db
		.insert(dailyUsage)
		.values({ userId, day, kind, count })
		.onConflictDoUpdate({
			target: [dailyUsage.userId, dailyUsage.day, dailyUsage.kind],
			set: { count: sql`${dailyUsage.count} + ${count}` },
			// `lte(count, limit - n)` and not `lt(count, limit)`: the test is
			// whether all n fit, not whether one does.
			setWhere: lte(dailyUsage.count, limit - count),
		})
		.returning({ count: dailyUsage.count });

	// No row means the `setWhere` rejected the update: the cap is already spent.
	if (!row) {
		return { allowed: false, limit, resetAt: nextUtcMidnight(now) };
	}

	return { allowed: true, remaining: Math.max(0, limit - row.count) };
}

export type QuotaSnapshot = {
	used: number;
	remaining: number;
	limit: number;
	resetAt: Date;
};

async function fetchQuotaSnapshot(
	userId: string,
	kind: UsageKind,
	day: string,
	now: Date,
): Promise<QuotaSnapshot> {
	const limit = DAILY_LIMITS[kind];

	const row = await db.query.dailyUsage.findFirst({
		where: and(
			eq(dailyUsage.userId, userId),
			eq(dailyUsage.day, day),
			eq(dailyUsage.kind, kind),
		),
	});

	const used = row?.count ?? 0;
	return {
		used,
		remaining: Math.max(0, limit - used),
		limit,
		resetAt: nextUtcMidnight(now),
	};
}

/**
 * Per-navigation cache for {@link peekDailyQuota}, keyed on the `Request`
 * object React Router hands to every loader matched for one navigation — the
 * app layout and `/upload` each read this user's quota in the same request,
 * and without this they were two round trips to the same row.
 */
const quotaSnapshotCache = new WeakMap<
	Request,
	Map<string, Promise<QuotaSnapshot>>
>();

/**
 * Today's usage for `kind`, without spending any of it.
 *
 * `consumeDailyQuota` is the gate on the write path; this is the read the UI
 * needs. The navbar chip and the quota-exhausted panel both show how much is
 * left, and until now nothing surfaced `remaining` at all — so an exhausted cap
 * reached the user as a generic `alert alert-error`, indistinguishable from a
 * network failure.
 *
 * No insert and no sweep: a row left over from an earlier day is simply ignored,
 * exactly as `consumeDailyQuota` ignores it — `day` is part of the key, so
 * today's count is a fresh row.
 *
 * `request` is optional and only enables the per-navigation cache above: pass
 * it whenever the caller is a route loader, so a layout and its child route
 * reading the same user's quota in one navigation share the one query.
 */
export async function peekDailyQuota(
	userId: string,
	kind: UsageKind,
	{ now = new Date(), request }: { now?: Date; request?: Request } = {},
): Promise<QuotaSnapshot> {
	const day = utcDay(now);

	if (!request) {
		return fetchQuotaSnapshot(userId, kind, day, now);
	}

	let forRequest = quotaSnapshotCache.get(request);
	if (!forRequest) {
		forRequest = new Map();
		quotaSnapshotCache.set(request, forRequest);
	}

	const cacheKey = `${userId}:${kind}:${day}`;
	let snapshot = forRequest.get(cacheKey);
	if (!snapshot) {
		snapshot = fetchQuotaSnapshot(userId, kind, day, now);
		forRequest.set(cacheKey, snapshot);
	}
	return snapshot;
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

/** When the cap lifts, phrased for the quota panel: "in about 6 hours". */
export function quotaResetLabel(resetAt: Date, now: Date = new Date()): string {
	return timeUntil(resetAt, now);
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
	const limitLine =
		kind === "receipt_upload"
			? `You've used all ${result.limit} scans for today.`
			: `You've reached today's limit for checking receipts.`;
	return `${limitLine} Try again ${timeUntil(result.resetAt, now)}.`;
}
