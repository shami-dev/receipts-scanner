import { data } from "react-router";
import { z } from "zod";
import { receiptStoredPublicId } from "~/lib/cloudinary.server";
import { listPendingReceiptIdsByPublicId } from "~/lib/pending-receipt.server";
import { MAX_BATCH_FILES } from "~/lib/receipt-upload";
import {
	HashSchema,
	type ScanProgressResponse,
} from "~/lib/receipt-upload-schema";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/resources.scan-progress";

const HashesSchema = z.array(HashSchema).min(1).max(MAX_BATCH_FILES);

/**
 * Which files of a running scan have been read, for `/upload`'s count.
 *
 * The scan is one request that answers once, at the end — but each file opens
 * its review the moment it is read, so the reviews are the progress. Files are
 * named by content hash, the same way the upload itself names them, and looked
 * up only among the signed-in user's own.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const hashes = HashesSchema.safeParse(
		new URL(request.url).searchParams.getAll("hash"),
	);
	if (!hashes.success) {
		return data({ error: "Couldn't check this scan." }, { status: 400 });
	}

	const response: ScanProgressResponse = {
		tokens: await listPendingReceiptIdsByPublicId(
			user.id,
			// A PDF's stored id carries its extension and a photo's does not, so
			// a hash alone has two possible ids. Only one can exist.
			hashes.data.flatMap((hash) => [
				receiptStoredPublicId(user.id, hash, "jpeg"),
				receiptStoredPublicId(user.id, hash, "pdf"),
			]),
		),
	};
	return data(response, { headers: { "Cache-Control": "no-store" } });
}
