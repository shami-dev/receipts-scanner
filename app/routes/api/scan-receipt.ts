import { waitUntil } from "@vercel/functions";
import { auth } from "~/lib/auth.server";
import { describeError } from "~/lib/describe-error";
import { consumeDailyQuota, dailyLimitMessage } from "~/lib/rate-limit.server";
import { ingestReceiptFile } from "~/lib/receipt-ingest.server";
import {
	ForgetScanSchema,
	type ScanAnswer,
	type UploadedFileRef,
	UploadedFileRefSchema,
} from "~/lib/receipt-upload-schema";
import {
	forgetFailedScan,
	noteScanEnded,
	noteScanStarted,
} from "~/lib/scan-log.server";
import type { Route } from "./+types/scan-receipt";

const answer = (body: ScanAnswer, status = 200) =>
	Response.json(body, { status });

/**
 * Starts reading one photo that the browser has uploaded, or, with DELETE,
 * forgets that one couldn't be read.
 *
 * It answers as soon as the scan is on its way, and the scan goes on by itself.
 * So the page can be closed from then on, and a phone that drops its connection
 * when it is put away loses nothing: `/resources/scan-progress` says how it
 * went. One photo is one request, so each is ready as soon as it is read, and
 * one that takes long holds up no other.
 */
export async function action({ request }: Route.ActionArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return answer({ error: "Couldn't scan this receipt. Sign in again." }, 401);
	}
	// Asked for by name, as a form on another site can post here too, cookies
	// included, but can't say that it sends JSON.
	const [mediaType] = (request.headers.get("content-type") ?? "").split(";");
	const isJson = mediaType.trim().toLowerCase() === "application/json";
	const body: unknown = isJson ? await request.json().catch(() => null) : null;
	const userId = session.user.id;

	if (request.method === "DELETE") {
		const file = ForgetScanSchema.safeParse(body);
		if (!file.success) return badRequest();
		await forgetFailedScan(userId, file.data.hash);
		return answer({ started: false });
	}

	const file = UploadedFileRefSchema.safeParse(body);
	if (request.method !== "POST" || !file.success) return badRequest();
	const { hash } = file.data;

	try {
		// Sent again by a phone that never heard the answer: it counts once.
		if (!(await noteScanStarted(userId, file.data))) {
			return answer({ started: true });
		}
	} catch (error) {
		console.error(`Couldn't start a scan: ${describeError(error)}`);
		return answer({ error: "Couldn't scan this receipt. Try again." }, 500);
	}
	try {
		const quota = await consumeDailyQuota(userId, "receipt_upload");
		if (!quota.allowed) {
			await noteScanEnded(userId, hash);
			return answer(
				{ error: dailyLimitMessage(quota, "receipt_upload"), noneLeft: true },
				429,
			);
		}
		waitUntil(scan(userId, file.data));
		return answer({ started: true, scansLeft: quota.remaining });
	} catch (error) {
		console.error(`Couldn't start a scan: ${describeError(error)}`);
		await noteScanEnded(userId, hash).catch(() => undefined);
		return answer({ error: "Couldn't scan this receipt. Try again." }, 500);
	}
}

const badRequest = () =>
	answer({ error: "Couldn't scan this receipt. Try again." }, 400);

/** Reads the photo, and notes how that went for the page to ask about. */
async function scan(userId: string, file: UploadedFileRef): Promise<void> {
	const { hash, filename } = file;
	try {
		const result = await ingestReceiptFile({ ...file, userId });
		if (result.ok) {
			await noteScanEnded(userId, hash);
			return;
		}
		const { message, reason, fix } = result;
		await noteScanEnded(userId, hash, { filename, message, reason, fix });
	} catch (error) {
		console.error(`Couldn't finish a scan: ${describeError(error)}`);
		await noteScanEnded(userId, hash, {
			filename,
			message: "Couldn't read this receipt. Try again.",
			reason: "transient",
			fix: "retry",
		}).catch(() => undefined);
	}
}
