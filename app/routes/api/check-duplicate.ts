import { Buffer } from "node:buffer";
import type { ActionFunctionArgs } from "react-router";
import { auth } from "~/lib/auth.server";
import {
	checkReceiptDuplicate,
	receiptPublicId,
} from "~/lib/cloudinary.server";
import { findPendingReceiptByPublicId } from "~/lib/pending-receipt.server";

export async function action({ request }: ActionFunctionArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return new Response(JSON.stringify({ error: "Unauthorized" }), {
			status: 401,
			headers: { "Content-Type": "application/json" },
		});
	}

	const formData = await request.formData();
	const file = formData.get("file");

	if (!(file instanceof File) || file.size === 0) {
		return new Response(
			JSON.stringify({ error: "No file provided.", duplicate: false }),
			{ status: 400, headers: { "Content-Type": "application/json" } },
		);
	}

	const arrayBuffer = await file.arrayBuffer();
	const data = Buffer.from(arrayBuffer);
	const userId = session.user.id;

	try {
		// A file whose review is still open is not a duplicate: its PDF is in
		// Cloudinary only because the upload now stores it before the review,
		// and uploading it again resumes that review.
		const resumable = await findPendingReceiptByPublicId(
			userId,
			receiptPublicId(data, userId),
		);
		if (resumable) {
			return new Response(JSON.stringify({ duplicate: false }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			});
		}

		const isDuplicate = await checkReceiptDuplicate(data, userId);
		return new Response(JSON.stringify({ duplicate: isDuplicate }), {
			status: 200,
			headers: { "Content-Type": "application/json" },
		});
	} catch {
		return new Response(
			JSON.stringify({ error: "Could not check receipt.", duplicate: false }),
			{ status: 500, headers: { "Content-Type": "application/json" } },
		);
	}
}
