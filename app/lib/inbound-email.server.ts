import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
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
	MAX_ATTACHMENTS_PER_EMAIL,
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
			// Not `receivedAt`: a delivery Resend retried for a while arrives
			// with an old one, and would read as stuck the moment it started.
			processingStartedAt: new Date(),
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
 * Where an email's attachments and text come from. An interface rather than
 * the Resend client itself so the processing below is testable without the
 * network.
 */
export type InboundEmailSource = {
	list(emailId: string): Promise<InboundAttachment[]>;
	download(url: string): Promise<Buffer>;
	/** The email's body as plain text, or null when it has none. */
	getText(emailId: string): Promise<string | null>;
};

/** How much of a message's text is kept for the "Show message" excerpt. */
const PREVIEW_MAX_CHARS = 600;

/**
 * Plain text out of an HTML body. Only for the excerpt: mail with no text
 * part (many providers send HTML alone) still has to show its message.
 */
function textFromHtml(html: string): string {
	return html
		.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#0?39;/g, "'")
		.replace(/&amp;/gi, "&");
}

/**
 * The excerpt stored for an email with nothing to scan: whitespace collapsed,
 * cut to {@link PREVIEW_MAX_CHARS}. Null when nothing is left.
 */
export function previewOf(text: string): string | null {
	const collapsed = text.replace(/\s+/g, " ").trim();
	if (!collapsed) return null;
	return collapsed.length > PREVIEW_MAX_CHARS
		? `${collapsed.slice(0, PREVIEW_MAX_CHARS).trimEnd()}…`
		: collapsed;
}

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

/** The {@link InboundEmailSource} backed by Resend's receiving API. */
export function resendEmailSource(apiKey: string): InboundEmailSource {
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
					`Couldn't list the email's attachments: ${error?.message ?? "no data"}`,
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
		async getText(emailId) {
			const { data, error } = await withTimeout(
				resend.emails.receiving.get(emailId),
				NETWORK_TIMEOUT_MS,
				"Reading the email timed out.",
			);
			if (error || !data) {
				throw new Error(
					`Couldn't read the email: ${error?.message ?? "no data"}`,
				);
			}
			return data.text ?? (data.html ? textFromHtml(data.html) : null);
		},
		async download(url) {
			const response = await fetch(url, {
				signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
			});
			if (!response.ok) {
				throw new Error("Couldn't download the attachment.");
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
 * the three only email can hit — the daily cap (an upload surfaces that before
 * anything is sent), a download that failed, and an attachment past the
 * per-email limit, which is recorded rather than dropped.
 */
export type InboundAttachmentFailure =
	| IngestFailureReason
	| "quota"
	| "download"
	| "over-limit";

/**
 * One entry of `inbound_emails.results.attachments`.
 *
 * `index` is the attachment's position among the email's scannable
 * attachments, so a later run can tell which ones it already handled. Rows
 * recorded before it was added have none: read it as the entry's position in
 * `attachments`, which was the same number for those rows.
 */
export type InboundAttachmentResult =
	| { index?: number; filename: string; ok: true; token: string }
	| {
			index?: number;
			filename: string;
			ok: false;
			reason: InboundAttachmentFailure;
			message: string;
	  };

/**
 * True when a result is something the user should look at. A duplicate isn't:
 * that receipt is already saved, so there is nothing left to do about it.
 */
function needsAttention(result: InboundAttachmentResult): boolean {
	return !result.ok && result.reason !== "duplicate";
}

/**
 * Failures a second run would only repeat: the same bytes get the same
 * answer. Retrying a "not a receipt" would spend a scan slot on a verdict
 * already given, and — ahead of the attachments past the limit — could keep
 * those from ever being reached.
 */
const FINAL_FAILURES: ReadonlySet<InboundAttachmentFailure> = new Set([
	"duplicate",
	"not-a-receipt",
	"too-large",
	"unsupported",
]);

/**
 * True when a Retry could still change this result: the daily cap, a failed
 * download or read, or an attachment past the per-email limit.
 */
function retryCouldChange(result: InboundAttachmentResult): boolean {
	return !result.ok && !FINAL_FAILURES.has(result.reason);
}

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
	/**
	 * A plain-text excerpt of the message, kept only for an email with nothing
	 * to scan — it is where a provider's auto-forward confirmation code lands.
	 * Removed on dismiss.
	 */
	preview?: string | null;
	/** Set only when `status` is `failed`. A `partial` email has none: it did produce reviews. */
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
	index: number,
	filename: string,
	result: IngestResult,
): InboundAttachmentResult {
	if (result.ok) return { index, filename, ok: true, token: result.token };
	return {
		index,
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
	| { index: number; filename: string; bytes: Buffer }
	| { index: number; filename: string; result: InboundAttachmentResult };

async function prepare(
	attachment: InboundAttachment,
	index: number,
	filename: string,
	source: InboundEmailSource,
): Promise<Prepared> {
	// Refused on the declared size before downloading: ingestion would refuse
	// the bytes anyway, so there is no reason to fetch 30 MB to find out.
	if (attachment.size > MAX_FILE_SIZE_BYTES) {
		return {
			index,
			filename,
			result: {
				index,
				filename,
				ok: false,
				reason: "too-large",
				message: FILE_TOO_LARGE_MESSAGE,
			},
		};
	}
	try {
		return {
			index,
			filename,
			bytes: await source.download(attachment.downloadUrl),
		};
	} catch (err) {
		return {
			index,
			filename,
			result: {
				index,
				filename,
				ok: false,
				reason: "download",
				message:
					err instanceof Error
						? err.message
						: "Couldn't download the attachment.",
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
 *
 * `previous` is a Retry's starting point: the results an earlier run wrote.
 * Attachments it settled — a review, or a failure a second run would only
 * repeat — are kept as they are and not downloaded again; the next
 * {@link MAX_ATTACHMENTS_PER_EMAIL} of the rest are scanned, so a Retry on an email over the limit works through it five at
 * a time. The list is fetched afresh either way — its download links expire.
 */
export async function processInboundEmail({
	inboundEmailId,
	userId,
	providerEmailId,
	from,
	subject,
	source,
	previous = [],
}: {
	inboundEmailId: string;
	userId: string;
	providerEmailId: string;
	from: string;
	subject: string | null;
	source: InboundEmailSource;
	previous?: InboundAttachmentResult[];
}): Promise<void> {
	let results: InboundAttachmentResult[];
	try {
		const settled = new Map(
			previous
				.map((result, position) => ({
					...result,
					index: result.index ?? position,
				}))
				.filter((result) => !retryCouldChange(result))
				.map((result) => [result.index, result]),
		);
		// Every scannable attachment is kept, so the ones past the limit are
		// written down rather than silently dropped.
		const scannable = (await source.list(providerEmailId))
			.filter(isScannableAttachment)
			.map((attachment, index) => ({
				attachment,
				index,
				filename: attachment.filename || `attachment-${index + 1}`,
			}));
		const unsettled = scannable.filter(({ index }) => !settled.has(index));
		const toScan = unsettled.slice(0, MAX_ATTACHMENTS_PER_EMAIL);
		const overLimit = unsettled.slice(MAX_ATTACHMENTS_PER_EMAIL);

		const prepared = await Promise.all(
			toScan.map(({ attachment, index, filename }) =>
				prepare(attachment, index, filename, source),
			),
		);

		const ingestions = new Map<string, Promise<IngestResult>>();
		const scanned = await Promise.all(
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
				return resultOf(item.index, item.filename, await ingestion);
			}),
		);
		results = [
			...settled.values(),
			...scanned,
			...overLimit.map(
				({ index, filename }): InboundAttachmentResult => ({
					index,
					filename,
					ok: false,
					reason: "over-limit",
					message: `Only ${MAX_ATTACHMENTS_PER_EMAIL} attachments in an email are scanned at a time.`,
				}),
			),
		].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
	} catch (err) {
		console.error("Inbound email processing failed", inboundEmailId, err);
		// A Retry that can't list the attachments — Resend no longer has the
		// email, or is down — keeps what earlier runs recorded: those reviews
		// exist, and the next Retry still needs to know not to redo them.
		await finish(inboundEmailId, userId, "failed", {
			attachments: previous,
			failure: "transient",
		});
		return;
	}

	if (results.some((result) => result.ok)) {
		// Some attachments became reviews. If any other one still needs a look
		// (failed, over the limit, held back by the daily cap), the email is
		// `partial` so it reaches the To review list instead of reading as done.
		await finish(
			inboundEmailId,
			userId,
			results.some(needsAttention) ? "partial" : "done",
			{ attachments: results },
		);
		return;
	}
	// No review to open, so the To review list has to show the email itself — and say
	// why, since "forward it again tomorrow" and "attach the receipt" are
	// different next steps.
	const failure = failureOf(results);
	await finish(inboundEmailId, userId, "failed", {
		attachments: results,
		failure,
		...(failure === "no-attachment"
			? { preview: await fetchPreview(source, providerEmailId) }
			: {}),
	});
}

/** The message excerpt, or null: a failed fetch must not lose the row. */
async function fetchPreview(
	source: InboundEmailSource,
	providerEmailId: string,
): Promise<string | null> {
	try {
		const text = await source.getText(providerEmailId);
		return text ? previewOf(text) : null;
	} catch (err) {
		console.error("Couldn't read an email's text", providerEmailId, err);
		return null;
	}
}

function failureOf(results: InboundAttachmentResult[]): InboundEmailFailure {
	if (results.length === 0) return "no-attachment";
	// Attachments past the limit were never tried, so they don't stop an email
	// the daily cap held back from reading as a quota failure.
	return results.every(
		(result) =>
			!result.ok &&
			(result.reason === "quota" || result.reason === "over-limit"),
	)
		? "quota"
		: "attachments-failed";
}

async function finish(
	inboundEmailId: string,
	userId: string,
	status: "done" | "partial" | "failed",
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
 * An email that needs the user's attention, as the To review list shows it:
 * who it was from, and why nothing (or not everything) came of it.
 *
 * `failure` is `"partial"` when some attachments did become reviews. The
 * counts are read off the recorded attachments, so they are all zero for an
 * email that is only stuck `processing`. Duplicates are in neither count:
 * that receipt is already saved.
 */
export type FailedInboundEmail = {
	id: string;
	from: string;
	subject: string | null;
	receivedAt: Date;
	failure: InboundEmailFailure | "partial";
	/** Every scannable attachment the email had, duplicates included. */
	total: number;
	/** Attachments that became reviews. */
	scanned: number;
	/** Attachments that need attention: failed, over the limit, or held back by the daily cap. */
	notScanned: number;
	/** `notScanned`, by reason. */
	reasons: Partial<Record<InboundAttachmentFailure, number>>;
	/** Attachments that were duplicates of a receipt already saved. */
	alreadySaved: number;
	/** A plain-text excerpt of the message, for an email with nothing to scan. */
	preview: string | null;
	/**
	 * A Retry could turn something up: the run stopped partway, or an
	 * attachment failed in a way that can change. Not for an email with
	 * nothing to scan, nor one whose failures would only repeat.
	 */
	retryable: boolean;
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

/**
 * A `processing` row whose run began more than {@link STALE_PROCESSING_MS}
 * ago. Timed from the latest run, so a Retry of an old email isn't stale the
 * moment it starts; rows from before that was recorded fall back to arrival.
 */
function staleProcessing(): SQL | undefined {
	const staleBefore = Math.floor((Date.now() - STALE_PROCESSING_MS) / 1000);
	return and(
		eq(inboundEmails.status, "processing"),
		sql`coalesce(${inboundEmails.processingStartedAt}, ${inboundEmails.receivedAt}) < ${staleBefore}`,
	);
}

function toFailedInboundEmail(row: {
	id: string;
	from: string;
	subject: string | null;
	receivedAt: Date;
	status: "processing" | "done" | "partial" | "failed";
	results: unknown;
}): FailedInboundEmail {
	const results = row.results as InboundEmailResults | null;
	let failure: FailedInboundEmail["failure"] = "transient";
	if (row.status === "partial") failure = "partial";
	else if (row.status === "failed") failure = results?.failure ?? "transient";

	const reasons: FailedInboundEmail["reasons"] = {};
	let scanned = 0;
	let notScanned = 0;
	let alreadySaved = 0;
	for (const result of results?.attachments ?? []) {
		if (result.ok) scanned += 1;
		else if (result.reason === "duplicate") alreadySaved += 1;
		else {
			notScanned += 1;
			reasons[result.reason] = (reasons[result.reason] ?? 0) + 1;
		}
	}
	return {
		id: row.id,
		from: row.from,
		subject: row.subject,
		receivedAt: row.receivedAt,
		failure,
		total: results?.attachments.length ?? 0,
		scanned,
		notScanned,
		reasons,
		alreadySaved,
		preview: results?.preview ?? null,
		retryable:
			failure === "transient" ||
			(results?.attachments ?? []).some(retryCouldChange),
	};
}

async function fetchFailedInboundEmails(
	userId: string,
): Promise<FailedInboundEmail[]> {
	const rows = await db.query.inboundEmails.findMany({
		where: and(
			eq(inboundEmails.userId, userId),
			isNull(inboundEmails.dismissedAt),
			or(
				inArray(inboundEmails.status, ["failed", "partial"]),
				staleProcessing(),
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
		// The message excerpt is the only copy of an email's text we keep, and
		// there is no reason to hold it once the user has let it go.
		.set({
			dismissedAt: new Date(),
			results: sql`json_remove(${inboundEmails.results}, '$.preview')`,
		})
		.where(
			and(
				inArray(inboundEmails.id, [...emailIds]),
				eq(inboundEmails.userId, userId),
			),
		);
}

/**
 * "Retry" on an email that needs attention: runs its attachments through
 * {@link processInboundEmail} again, from what the last run recorded.
 *
 * The claim is one conditional update, so of two Retries on the same email —
 * two tabs, or a Retry while the webhook's own run is still going — only one
 * gets the row and the other does nothing. Only a row the To review list
 * would show can be claimed: failed, partial, or stuck past the stale window.
 * A claimed run that is cut off leaves the row `processing`, and it becomes
 * retryable again once that goes stale.
 *
 * Resolves once the run has finished and written its results. Returns false
 * when there was nothing to claim.
 */
export async function retryInboundEmail(
	emailId: string,
	userId: string,
	source: InboundEmailSource,
): Promise<boolean> {
	const [claimed] = await db
		.update(inboundEmails)
		.set({ status: "processing", processingStartedAt: new Date() })
		.where(
			and(
				eq(inboundEmails.id, emailId),
				eq(inboundEmails.userId, userId),
				isNull(inboundEmails.dismissedAt),
				or(
					inArray(inboundEmails.status, ["failed", "partial"]),
					staleProcessing(),
				),
			),
		)
		.returning({
			providerEmailId: inboundEmails.providerEmailId,
			from: inboundEmails.from,
			subject: inboundEmails.subject,
			results: inboundEmails.results,
		});
	if (!claimed) return false;

	const results = claimed.results as InboundEmailResults | null;
	await processInboundEmail({
		inboundEmailId: emailId,
		userId,
		providerEmailId: claimed.providerEmailId,
		from: claimed.from,
		subject: claimed.subject,
		source,
		previous: results?.attachments ?? [],
	});
	return true;
}
