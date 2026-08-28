import { Buffer } from "node:buffer";
import type { ActionFunctionArgs } from "react-router";
import { auth } from "~/lib/auth.server";
import {
	checkReceiptDuplicate,
	receiptPublicId,
} from "~/lib/cloudinary.server";
import { detectFileType, NOT_SUPPORTED_MESSAGE } from "~/lib/file-type";
import { findPendingReceiptByPublicId } from "~/lib/pending-receipt.server";
import { consumeDailyQuota, dailyLimitMessage } from "~/lib/rate-limit.server";

/**
 * The client's pre-flight check before spending an upload on a file the user
 * already scanned. It answers with `duplicate`, never with the receipt.
 *
 * Every field of the response is JSON because the caller is `fetch`, not a
 * navigation — this route has no component.
 */
function json(body: Record<string, unknown>, status: number) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

export async function action({ request }: ActionFunctionArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return json({ error: "Unauthorized" }, 401);
	}

	const formData = await request.formData();
	const file = formData.get("file");

	if (!(file instanceof File) || file.size === 0) {
		return json({ error: "No file provided.", duplicate: false }, 400);
	}

	const arrayBuffer = await file.arrayBuffer();
	const data = Buffer.from(arrayBuffer);
	const userId = session.user.id;

	// Same rule as the upload action: the bytes decide, not the filename. An
	// unsupported format has no business reaching Cloudinary's Admin API either.
	const fileType = detectFileType(data);
	if (!fileType) {
		return json({ error: NOT_SUPPORTED_MESSAGE, duplicate: false }, 400);
	}

	// This route is authenticated but otherwise unbounded, and each call costs
	// an Admin API request against the account's rate limit. Counted after the
	// free checks so a rejected file does not spend a slot.
	const quota = await consumeDailyQuota(userId, "duplicate_check");
	if (!quota.allowed) {
		return json(
			{
				error: dailyLimitMessage(quota, "duplicate_check"),
				duplicate: false,
			},
			429,
		);
	}

	try {
		// A file whose review is still open is not a duplicate: its PDF is in
		// Cloudinary only because the upload now stores it before the review.
		// The client turns `resumable` into an explicit resume-or-start-over
		// choice rather than silently reopening a stale draft.
		const resumable = await findPendingReceiptByPublicId(
			userId,
			receiptPublicId(data, userId, fileType),
		);
		if (resumable) {
			return json(
				{
					duplicate: false,
					resumable: { token: resumable.id, filename: resumable.filename },
				},
				200,
			);
		}

		const isDuplicate = await checkReceiptDuplicate(data, userId, fileType);
		return json({ duplicate: isDuplicate }, 200);
	} catch {
		return json({ error: "Could not check receipt.", duplicate: false }, 500);
	}
}
