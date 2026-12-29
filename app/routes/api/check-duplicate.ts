import { z } from "zod";
import { auth } from "~/lib/auth.server";
import {
	receiptStoredPublicId,
	receiptThumbnailUrl,
	signReceiptUpload,
} from "~/lib/cloudinary.server";
import { describeError } from "~/lib/describe-error";
import { DETECTABLE_FILE_TYPES } from "~/lib/file-type";
import { consumeDailyQuota, dailyLimitMessage } from "~/lib/rate-limit.server";
import { classifyReceiptFile } from "~/lib/receipt-ingest.server";
import type { PreflightResponse } from "~/lib/receipt-upload-schema";
import type { Route } from "./+types/check-duplicate";

/**
 * The pre-flight the browser runs before it uploads anything.
 *
 * It used to be handed the file, because the server was the only thing that
 * could hash it. The browser hashes it now (`crypto.subtle.digest`) and this
 * endpoint answers on the hash alone — so the request is a few hundred bytes
 * whatever the file weighs, and the one round trip that used to carry a photo
 * up to Vercel's 4.5 MB proxy limit carries nothing at all.
 *
 * In exchange it answers a second question: *where* to upload. A signed ticket
 * is issued only when the file is one this user may actually store, which is
 * what keeps a signature from becoming a general-purpose write token.
 *
 * Every field of the response is JSON because the caller is `fetch`, not a
 * navigation — this route has no component.
 */
function json(body: PreflightResponse | { error: string }, status: number) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

/** A SHA-256 as `crypto.subtle.digest` renders it: 64 lowercase hex digits. */
const RequestSchema = z.object({
	hash: z.string().regex(/^[0-9a-f]{64}$/),
	fileType: z.enum(DETECTABLE_FILE_TYPES),
});

export async function action({ request }: Route.ActionArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return json({ error: "Couldn't check this receipt. Sign in again." }, 401);
	}

	// A cross-origin `<form>` can send `text/plain` and still land here as
	// naive JSON if this were skipped — the browser's cookie rides along
	// regardless of origin, and only the body's declared type is under the
	// requester's control. `request.json()` alone does not check it.
	if (!request.headers.get("content-type")?.includes("application/json")) {
		return json({ error: "Couldn't check this receipt. Try again." }, 400);
	}

	const parsed = RequestSchema.safeParse(
		await request.json().catch(() => null),
	);
	if (!parsed.success) {
		return json({ error: "Couldn't check this receipt. Try again." }, 400);
	}

	const userId = session.user.id;
	const { hash, fileType } = parsed.data;
	const publicId = receiptStoredPublicId(userId, hash, fileType);

	// This route is authenticated but otherwise unbounded, and each call can
	// cost an Admin API request against the account's rate limit. Counted after
	// the free checks so a rejected request does not spend a slot.
	const quota = await consumeDailyQuota(userId, "duplicate_check");
	if (!quota.allowed) {
		return json({ error: dailyLimitMessage(quota, "duplicate_check") }, 429);
	}

	try {
		const verdict = await classifyReceiptFile(userId, publicId);

		// A stored file can be shown; one the browser has not uploaded yet
		// cannot, so the thumbnail rides along only on the two verdicts that
		// mean the bytes are already there.
		if (verdict.kind === "saved") {
			return json(
				{
					publicId,
					duplicate: true,
					thumbnailUrl: receiptThumbnailUrl(publicId, fileType),
					matchedReceipt: verdict.receipt,
				},
				200,
			);
		}

		if (verdict.kind === "pending") {
			// A file whose review is still open is not a duplicate: it is in
			// Cloudinary only because the upload stores it before the review.
			// The client turns this into an explicit resume-or-start-over
			// choice rather than silently reopening a stale draft.
			return json(
				{
					publicId,
					duplicate: false,
					resumable: { token: verdict.token, filename: verdict.filename },
					thumbnailUrl: receiptThumbnailUrl(publicId, fileType),
				},
				200,
			);
		}

		// "new", "orphan" and "unverified" all proceed. An orphan is a blob left
		// behind by a browser that uploaded and then went away; the signed
		// ticket carries `overwrite: true`, so the file is simply written again —
		// which is also why a Cloudinary check that could not answer is no
		// reason to refuse the upload.
		return json(
			{
				publicId,
				duplicate: false,
				upload: signReceiptUpload(userId, hash, fileType),
			},
			200,
		);
	} catch (err) {
		console.error(`Could not check ${publicId}: ${describeError(err)}`);
		return json({ error: "Couldn't check this receipt. Try again." }, 500);
	}
}
