import { Buffer } from "node:buffer";
import type { ActionFunctionArgs } from "react-router";
import { auth } from "~/lib/auth.server";
import { checkReceiptDuplicate } from "~/lib/cloudinary.server";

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
