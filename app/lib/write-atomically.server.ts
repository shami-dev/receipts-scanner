import { db } from "../../db";

/**
 * One statement of a save's write batch — see `writeAtomically`.
 */
export type WriteStatement = Parameters<typeof db.batch>[0][number];

/**
 * Runs a save's statements as one libSQL batch: a single round trip, applied
 * atomically — all of it lands or none of it does.
 *
 * `db` is a remote Turso connection in production, where every awaited query
 * is its own network round trip. A save used to walk each line's taxonomy one
 * `await` at a time inside an interactive transaction — two round trips for a
 * line whose alias was already known, seven to nine for a new one — so a
 * 30-line receipt made tens to hundreds of sequential trips while holding the
 * database's write lock. Every id a save writes is known before it writes
 * (derived from names, or generated here), and whatever does depend on the
 * database's current state is resolved by a subquery inside the batch itself,
 * so nothing needs a result back mid-write.
 *
 * Every caller's batch opens with a write statement. Drizzle sends batches in
 * libSQL's default "deferred" mode, where that first write is what starts the
 * write transaction — waiting on a concurrent writer, as an immediate one
 * would, with no earlier read snapshot that could go stale and fail an
 * upgrade. From there the lock is held to the end, so the batch's subqueries
 * read a state no concurrent save can change under them — the race the old
 * per-line `onConflictDoNothing` + re-lookup handled cannot happen inside one.
 * Keep a write first when adding a caller.
 */
export async function writeAtomically(
	statements: WriteStatement[],
): Promise<void> {
	const [first, ...rest] = statements;
	if (first === undefined) return;
	await db.batch([first, ...rest]);
}
