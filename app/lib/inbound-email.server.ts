import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { Resend } from "resend";
import { receiptContentHash } from "~/lib/cloudinary.server";
import {
	type IngestFailureReason,
	type IngestResult,
	ingestReceiptBytes,
	withTimeout,
} from "~/lib/receipt-ingest.server";
import {
	FILE_TOO_LARGE_MESSAGE,
	MAX_FILE_SIZE_BYTES,
} from "~/lib/receipt-upload";
import { db, schema } from "../../db";

const { inboundAddresses, inboundEmails } = schema;

/**
 * Email intake: a receipt forwarded to `receipts+<token>@<domain>` becomes a
 * review in the To review list, through the same `ingestReceiptBytes` a server-side
 * upload would use.
 *
 * The webhook route only verifies, resolves and records; everything that costs
 * time (listing attachments, downloading, extracting) happens here, in the
 * background, after the webhook has already been answered.
 */

/** The address's local-part prefix, before the `+<token>`. */
const LOCAL_PART_PREFIX = "receipts+";

/** A token as `inbound_addresses` stores it: 16 characters of lowercase base32. */
export const INBOUND_TOKEN_PATTERN = /^[a-z2-7]{16}$/;

/**
 * The most attachments one email may turn into reviews.
 *
 * Matches the browser's batch size, and for the same reason: they extract in
 * parallel inside one function, and five 120s-capped extractions is what fits
 * the 300s ceiling that `waitUntil` work still counts against.
 */
export const MAX_ATTACHMENTS_PER_EMAIL = 5;

/**
 * Pulls the token out of one recipient address, or `null` when the address is
 * not one of ours.
 *
 * Accepts the `Name <addr>` form as well as a bare address, since the webhook
 * passes on whatever the sending client wrote. Mail routing compares addresses
 * case-insensitively, so this does too — a client that upper-cases the whole
 * address still reaches the right user.
 */
export function inboundTokenFromAddress(
	address: string,
	domain: string,
): string | null {
	const bracketed = address.match(/<([^<>]+)>/);
	const bare = (bracketed ? bracketed[1] : address).trim().toLowerCase();
	const at = bare.lastIndexOf("@");
	if (at === -1) return null;

	const local = bare.slice(0, at);
	if (bare.slice(at + 1) !== domain.toLowerCase()) return null;
	if (!local.startsWith(LOCAL_PART_PREFIX)) return null;

	const token = local.slice(LOCAL_PART_PREFIX.length);
	return INBOUND_TOKEN_PATTERN.test(token) ? token : null;
}

/**
 * The user one of `recipients` belongs to, or `null` when none does.
 *
 * The one query in email intake not scoped by `userId`, necessarily: finding
 * the user is what it is for. The token is the only credential an email
 * carries, which is why it is random rather than derived from the account.
 *
 * Takes every address the email names (`to` and `received_for`), because a
 * forward via a mailing list or a Bcc leaves the private address only in
 * `received_for`. More than one match — the same email sent to two users'
 * addresses — resolves to one of them: each copy Resend delivers is a
 * separate event with its own `received_for`, and the idempotency key is the
 * email id, so only one row could be recorded anyway.
 */
export async function resolveInboundUser(
	recipients: readonly string[],
	domain: string,
): Promise<string | null> {
	const tokens = [
		...new Set(
			recipients
				.map((address) => inboundTokenFromAddress(address, domain))
				.filter((token): token is string => token !== null),
		),
	];
	if (tokens.length === 0) return null;

	const [row] = await db
		.select({ userId: inboundAddresses.userId })
		.from(inboundAddresses)
		.where(inArray(inboundAddresses.token, tokens))
		.limit(1);
	return row?.userId ?? null;
}

/**
 * Records that an email arrived, or returns `null` when it already had.
 *
 * The unique `provider_email_id` is the webhook's idempotency: Resend retries a
 * delivery it did not see acknowledged, and a retry must not extract (and
 * charge for) the same attachments a second time.
 */
export async function recordInboundEmail({
	userId,
	providerEmailId,
	from,
	subject,
	receivedAt,
}: {
	userId: string;
	providerEmailId: string;
	from: string;
	subject: string | null;
	receivedAt: Date;
}): Promise<string | null> {
	const [row] = await db
		.insert(inboundEmails)
		.values({
			id: randomUUID(),
			userId,
			providerEmailId,
			from,
			subject,
			receivedAt,
		})
		.onConflictDoNothing({ target: inboundEmails.providerEmailId })
		.returning({ id: inboundEmails.id });
	return row?.id ?? null;
}

/** One attachment as the email provider describes it before download. */
export type InboundAttachment = {
	filename?: string | null;
	size: number;
	contentType: string;
	contentDisposition: string | null;
	downloadUrl: string;
};

/**
 * Where attachments come from. An interface rather than the Resend client
 * itself so the processing below is testable without the network.
 */
export type AttachmentSource = {
	list(emailId: string): Promise<InboundAttachment[]>;
	download(url: string): Promise<Buffer>;
};

/**
 * How long listing or downloading may take before it is given up on.
 *
 * The webhook has already been answered when these run, so nothing retries a
 * hang: without a bound, a stalled request would hold the function open until
 * Vercel killed it and leave the email `processing` with no result written.
 * Both calls are small and to Resend's own infrastructure, so a generous 30s
 * still leaves the 300s ceiling to the extractions.
 */
const NETWORK_TIMEOUT_MS = 30_000;

/** The {@link AttachmentSource} backed by Resend's receiving API. */
export function resendAttachmentSource(apiKey: string): AttachmentSource {
	const resend = new Resend(apiKey);
	return {
		async list(emailId) {
			const { data, error } = await withTimeout(
				resend.emails.receiving.attachments.list({ emailId }),
				NETWORK_TIMEOUT_MS,
				"Listing the email's attachments timed out.",
			);
			if (error || !data) {
				throw new Error(
					`Could not list the email's attachments: ${error?.message ?? "no data"}`,
				);
			}
			return data.data.map((attachment) => ({
				filename: attachment.filename,
				size: attachment.size,
				contentType: attachment.content_type,
				contentDisposition: attachment.content_disposition,
				downloadUrl: attachment.download_url,
			}));
		},
		async download(url) {
			const response = await fetch(url, {
				signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
			});
			if (!response.ok) {
				throw new Error(
					`Could not download the attachment (${response.status}).`,
				);
			}
			// The declared size was already checked before this call; this is
			// the same cap on what the server actually says it is sending, so a
			// mismatch is refused before the body is buffered.
			const length = Number(response.headers.get("content-length"));
			if (length > MAX_FILE_SIZE_BYTES) {
				await response.body?.cancel();
				throw new Error(FILE_TOO_LARGE_MESSAGE);
			}
			return Buffer.from(await response.arrayBuffer());
		},
	};
}

/**
 * Why an attachment did not become a review: every reason ingestion has, plus
 * the two only email can hit — the daily cap (an upload surfaces that before
 * anything is sent) and a download that failed.
 */
export type InboundAttachmentFailure =
	| IngestFailureReason
	| "quota"
	| "download";

/** One entry of `inbound_emails.results.attachments`. */
export type InboundAttachmentResult =
	| { filename: string; ok: true; token: string }
	| {
			filename: string;
			ok: false;
			reason: InboundAttachmentFailure;
			message: string;
	  };

/**
 * Why an email as a whole produced no review — what the To review list names the row by. Stored rather than derived from `attachments` because two of these look
 * identical there: an email with nothing to scan and one whose attachments
 * could not even be listed both have none.
 */
export type InboundEmailFailure =
	/** No attachment was a file in a format the scanner reads. */
	| "no-attachment"
	/** Every scannable attachment was refused by the daily cap. */
	| "quota"
	/** Attachments were read, and every one of them failed. */
	| "attachments-failed"
	/** Something outside the attachments went wrong, e.g. listing them. */
	| "transient";

/** `inbound_emails.results`: what became of the email and each attachment. */
export type InboundEmailResults = {
	attachments: InboundAttachmentResult[];
	/** Set only when `status` is `failed`. */
	failure?: InboundEmailFailure;
};

/**
 * Content types worth downloading. The bytes still decide (`detectFileType`
 * runs inside ingestion), so this only has to keep obviously-not-a-receipt
 * parts — a `.ics`, a signature `.vcf` — from costing a download.
 */
const SCANNABLE_CONTENT_TYPES = new Set([
	"application/pdf",
	"image/jpeg",
	"image/jpg",
	"image/png",
	"image/heic",
	"image/heif",
]);

/**
 * Mail clients that do not know a file's type send `application/octet-stream`
 * — a PDF from some scanners' share sheets arrives that way — so that one is
 * taken on a matching extension.
 */
const SCANNABLE_EXTENSION = /\.(pdf|jpe?g|png|heic|heif)$/i;

/**
 * True when an attachment is a file someone attached, in a format the scanner
 * reads.
 *
 * Inline parts are left out: they are the logos and tracking pixels an HTML
 * email embeds, and scanning a shop's logo would spend a quota slot to
 * produce a "not a receipt" failure.
 */
export function isScannableAttachment(attachment: InboundAttachment): boolean {
	if (attachment.contentDisposition === "inline") return false;
	const contentType = attachment.contentType.split(";")[0].trim().toLowerCase();
	if (SCANNABLE_CONTENT_TYPES.has(contentType)) return true;
	return (
		contentType === "application/octet-stream" &&
		SCANNABLE_EXTENSION.test(attachment.filename ?? "")
	);
}

function resultOf(
	filename: string,
	result: IngestResult,
): InboundAttachmentResult {
	if (result.ok) return { filename, ok: true, token: result.token };
	return {
		filename,
		ok: false,
		// Ingestion reports an exhausted cap as a transient 429; email names it
		// on its own, because "forward it again tomorrow" is a different next
		// step from "try again".
		reason: result.status === 429 ? "quota" : result.reason,
		message: result.message,
	};
}

/** A downloaded attachment, or the result that stands in for it. */
type Prepared =
	| { filename: string; bytes: Buffer }
	| { filename: string; result: InboundAttachmentResult };

async function prepare(
	attachment: InboundAttachment,
	filename: string,
	source: AttachmentSource,
): Promise<Prepared> {
	// Refused on the declared size before downloading: ingestion would refuse
	// the bytes anyway, so there is no reason to fetch 30 MB to find out.
	if (attachment.size > MAX_FILE_SIZE_BYTES) {
		return {
			filename,
			result: {
				filename,
				ok: false,
				reason: "too-large",
				message: FILE_TOO_LARGE_MESSAGE,
			},
		};
	}
	try {
		return { filename, bytes: await source.download(attachment.downloadUrl) };
	} catch (err) {
		return {
			filename,
			result: {
				filename,
				ok: false,
				reason: "download",
				message:
					err instanceof Error
						? err.message
						: "Could not download the attachment.",
			},
		};
	}
}

/**
 * Turns one recorded email's attachments into reviews, and writes down what
 * became of each.
 *
 * Never throws: it runs after the webhook has been answered, so an escaped
 * error would leave the row `processing` forever with nobody to report it to.
 * Anything unexpected marks the email `failed` instead.
 *
 * Downloads all attachments before ingesting any, then ingests identical bytes
 * once: two copies of one receipt in the same email would otherwise race
 * through ingestion in parallel, both find the file new, and both be charged.
 */
export async function processInboundEmail({
	inboundEmailId,
	userId,
	providerEmailId,
	from,
	subject,
	source,
}: {
	inboundEmailId: string;
	userId: string;
	providerEmailId: string;
	from: string;
	subject: string | null;
	source: AttachmentSource;
}): Promise<void> {
	let results: InboundAttachmentResult[];
	try {
		const attachments = (await source.list(providerEmailId))
			.filter(isScannableAttachment)
			.slice(0, MAX_ATTACHMENTS_PER_EMAIL);

		const prepared = await Promise.all(
			attachments.map((attachment, i) =>
				prepare(
					attachment,
					attachment.filename || `attachment-${i + 1}`,
					source,
				),
			),
		);

		const ingestions = new Map<string, Promise<IngestResult>>();
		results = await Promise.all(
			prepared.map(async (item) => {
				if ("result" in item) return item.result;
				const hash = receiptContentHash(item.bytes);
				let ingestion = ingestions.get(hash);
				if (!ingestion) {
					ingestion = ingestReceiptBytes({
						userId,
						bytes: item.bytes,
						filename: item.filename,
						source: {
							kind: "email",
							from,
							...(subject ? { subject } : {}),
						},
					});
					ingestions.set(hash, ingestion);
				}
				return resultOf(item.filename, await ingestion);
			}),
		);
	} catch (err) {
		console.error("Inbound email processing failed", inboundEmailId, err);
		await finish(inboundEmailId, userId, "failed", {
			attachments: [],
			failure: "transient",
		});
		return;
	}

	if (results.some((result) => result.ok)) {
		await finish(inboundEmailId, userId, "done", { attachments: results });
		return;
	}
	// No review to open, so the To review list has to show the email itself — and say
	// why, since "forward it again tomorrow" and "attach the receipt" are
	// different next steps.
	await finish(inboundEmailId, userId, "failed", {
		attachments: results,
		failure: failureOf(results),
	});
}

function failureOf(results: InboundAttachmentResult[]): InboundEmailFailure {
	if (results.length === 0) return "no-attachment";
	return results.every((result) => !result.ok && result.reason === "quota")
		? "quota"
		: "attachments-failed";
}

async function finish(
	inboundEmailId: string,
	userId: string,
	status: "done" | "failed",
	results: InboundEmailResults,
): Promise<void> {
	try {
		await db
			.update(inboundEmails)
			.set({ status, results })
			.where(
				and(
					eq(inboundEmails.id, inboundEmailId),
					eq(inboundEmails.userId, userId),
				),
			);
	} catch (err) {
		console.error(
			"Could not record inbound email result",
			inboundEmailId,
			userId,
			err,
		);
	}
}

/**
 * An email that produced no review, as the To review list shows it: who it was from,
 * and why nothing came of it.
 */
export type FailedInboundEmail = {
	id: string;
	from: string;
	subject: string | null;
	receivedAt: Date;
	failure: InboundEmailFailure;
};

/**
 * How long a `processing` row is trusted before the To review list stops waiting on it.
 *
 * There is no sweep that marks a stuck row `failed` — the only way it can stay
 * `processing` forever is Vercel killing the function past its 300s ceiling,
 * which happens well inside this window — so a row still `processing` after
 * it is shown as failed (reason `"transient"`) without writing anything back:
 * the background job may yet finish and overwrite it, at which point it stops
 * matching this query on its own.
 */
const STALE_PROCESSING_MS = 10 * 60 * 1000;

function toFailedInboundEmail(row: {
	id: string;
	from: string;
	subject: string | null;
	receivedAt: Date;
	status: "processing" | "done" | "failed";
	results: unknown;
}): FailedInboundEmail {
	const failure =
		row.status === "failed"
			? ((row.results as InboundEmailResults | null)?.failure ?? "transient")
			: "transient";
	return {
		id: row.id,
		from: row.from,
		subject: row.subject,
		receivedAt: row.receivedAt,
		failure,
	};
}

async function fetchFailedInboundEmails(
	userId: string,
): Promise<FailedInboundEmail[]> {
	const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);
	const rows = await db.query.inboundEmails.findMany({
		where: and(
			eq(inboundEmails.userId, userId),
			isNull(inboundEmails.dismissedAt),
			or(
				eq(inboundEmails.status, "failed"),
				and(
					eq(inboundEmails.status, "processing"),
					lt(inboundEmails.receivedAt, staleBefore),
				),
			),
		),
		orderBy: (table, { asc }) => [asc(table.receivedAt), asc(table.id)],
	});
	return rows.map(toFailedInboundEmail);
}

/**
 * Per-navigation cache for {@link listFailedInboundEmails}, matching
 * `pendingReceiptsCache` in `pending-receipt.server.ts`: the layout's nav
 * badge and `/to-review` itself both read this on the same request.
 */
const failedInboundEmailsCache = new WeakMap<
	Request,
	Map<string, Promise<FailedInboundEmail[]>>
>();

/** This user's undismissed failed (or stuck) emails, oldest first. */
export async function listFailedInboundEmails(
	userId: string,
	{ request }: { request?: Request } = {},
): Promise<FailedInboundEmail[]> {
	if (!request) return fetchFailedInboundEmails(userId);

	let forRequest = failedInboundEmailsCache.get(request);
	if (!forRequest) {
		forRequest = new Map();
		failedInboundEmailsCache.set(request, forRequest);
	}
	let promise = forRequest.get(userId);
	if (!promise) {
		promise = fetchFailedInboundEmails(userId);
		forRequest.set(userId, promise);
	}
	return promise;
}

/** How many failed emails are waiting for a look — folded into the nav badge. */
export async function countFailedInboundEmails(
	userId: string,
	options: { request?: Request } = {},
): Promise<number> {
	const rows = await listFailedInboundEmails(userId, options);
	return rows.length;
}

/** "Dismiss" on a failed-email row — hides it without touching any receipt. */
export async function dismissInboundEmail(
	emailId: string,
	userId: string,
): Promise<void> {
	await dismissInboundEmails([emailId], userId);
}

/**
 * "Dismiss all" — by the ids the page listed, not every undismissed row, so an
 * email that failed after the page loaded isn't hidden before it's been seen.
 */
export async function dismissInboundEmails(
	emailIds: readonly string[],
	userId: string,
): Promise<void> {
	if (emailIds.length === 0) return;
	await db
		.update(inboundEmails)
		.set({ dismissedAt: new Date() })
		.where(
			and(
				inArray(inboundEmails.id, [...emailIds]),
				eq(inboundEmails.userId, userId),
			),
		);
}
