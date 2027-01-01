import { data } from "react-router";
import { z } from "zod";
import { receiptStoredPublicId } from "~/lib/cloudinary.server";
import {
	listPendingReceipts,
	listPendingReceiptsByPublicId,
} from "~/lib/pending-receipt.server";
import { HashSchema } from "~/lib/receipt-upload-schema";
import { requireUser } from "~/lib/require-user.server";
import { openTickets } from "~/lib/review-opening.server";
import { readScanLog } from "~/lib/scan-log.server";
import { MAX_ASKED, type ScanProgress } from "~/lib/scan-progress";

import type { Route } from "./+types/resources.scan-progress";

const HashesSchema = z.array(HashSchema).min(1).max(MAX_ASKED);

/**
 * How the photos being read are doing, for `/upload`: read, failed or still
 * under way. One that is none of these was read, and its review saved or
 * discarded since.
 *
 * Files are named by content hash, the same way the upload itself names them,
 * and looked up only among the signed-in user's own.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const hashes = HashesSchema.safeParse(
		new URL(request.url).searchParams.getAll("hash"),
	);
	if (!hashes.success) {
		return data({ error: "Couldn't check this scan." }, { status: 400 });
	}
	const asked = new Set(hashes.data);

	// First, and not at the same time: a scan leaves its review before it is
	// noted as over, so one that is over by now has its review below.
	const { running, failed } = await readScanLog(user.id);
	const progress: ScanProgress = {
		read: await readFiles(user.id, hashes.data),
		running: running.filter((hash) => asked.has(hash)),
		failed: failed.filter(({ hash }) => asked.has(hash)),
	};
	return data(progress, { headers: { "Cache-Control": "no-store" } });
}

/** The ones with a review, each with the ticket To review has for it. */
async function readFiles(
	userId: string,
	hashes: readonly string[],
): Promise<ScanProgress["read"]> {
	// A PDF's stored id carries its extension and a photo's does not, so a hash
	// alone has two possible ids. Only one can exist.
	const hashOf = new Map(
		hashes.flatMap((hash) =>
			(["jpeg", "pdf"] as const).map(
				(type) => [receiptStoredPublicId(userId, hash, type), hash] as const,
			),
		),
	);
	const reviews = await listPendingReceiptsByPublicId(userId, [
		...hashOf.keys(),
	]);
	if (reviews.length === 0) return [];
	// All that wait, as a ticket also says when two of them look the same.
	const tickets = await openTickets(await listPendingReceipts(userId), userId);
	return reviews.flatMap(({ token, publicId }) => {
		const hash = hashOf.get(publicId);
		const ticket = tickets.find((candidate) => candidate.token === token);
		return hash && ticket ? { hash, ticket } : [];
	});
}
