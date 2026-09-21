import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db";

const { inboundAddresses } = schema;

/**
 * A user's private receipts address: created lazily the first time the To review list
 * address card is viewed, rather than at signup, since most users may never
 * forward a receipt.
 */

/** The alphabet `INBOUND_TOKEN_PATTERN` accepts: lowercase base32. */
const TOKEN_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const TOKEN_LENGTH = 16;

export function generateInboundToken(): string {
	let token = "";
	for (let i = 0; i < TOKEN_LENGTH; i++) {
		token += TOKEN_ALPHABET[randomInt(TOKEN_ALPHABET.length)];
	}
	return token;
}

/** Builds the full address a user forwards receipts to. */
export function inboundAddressString(token: string, domain: string): string {
	return `receipts+${token}@${domain}`;
}

/**
 * This user's token, creating the row on first call.
 *
 * The retry loop below is for a race between two calls for the *same* user
 * (the `userId` conflict), not a token collision: with 32^16 possibilities a
 * fresh token colliding with another user's existing one is astronomically
 * unlikely, and — unlike the `userId` race — is not something this retries,
 * since it would need a different conflict target to detect.
 */
export async function getOrCreateInboundAddress(
	userId: string,
): Promise<string> {
	const existing = await db.query.inboundAddresses.findFirst({
		where: eq(inboundAddresses.userId, userId),
	});
	if (existing) return existing.token;

	for (let attempt = 0; attempt < 5; attempt++) {
		const token = generateInboundToken();
		const [row] = await db
			.insert(inboundAddresses)
			.values({ userId, token })
			.onConflictDoNothing({ target: inboundAddresses.userId })
			.returning({ token: inboundAddresses.token });
		if (row) return row.token;

		// Lost a race with a concurrent call for the same user (the `userId`
		// conflict), not a token collision — the row now exists, so read it back.
		const nowExisting = await db.query.inboundAddresses.findFirst({
			where: eq(inboundAddresses.userId, userId),
		});
		if (nowExisting) return nowExisting.token;
	}
	throw new Error("Could not create a receipts address after 5 attempts.");
}

/**
 * Rotates this user's token — "Replace address" on the To review list card. The old
 * address stops resolving immediately, since `resolveInboundUser` only ever
 * looks up the current row.
 */
export async function rotateInboundAddress(userId: string): Promise<string> {
	const token = generateInboundToken();
	const [row] = await db
		.insert(inboundAddresses)
		.values({ userId, token })
		.onConflictDoUpdate({
			target: inboundAddresses.userId,
			set: { token },
		})
		.returning({ token: inboundAddresses.token });
	if (!row) throw new Error("Could not replace the receipts address.");
	return row.token;
}
