import { useEffect, useId, useRef, useState } from "react";
import { data, Link, useFetcher, useRevalidator } from "react-router";
import { EnvelopeIcon } from "~/components/icons";
import { DiscardDialog } from "~/components/review/discard-dialog";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { AddressCard } from "~/components/to-review/address-card";
import { BulkDiscardDialog } from "~/components/to-review/bulk-discard-dialog";
import { ReplaceAddressDialog } from "~/components/to-review/replace-address-dialog";
import { Badge } from "~/components/ui/badge";
import { FlashToast } from "~/components/ui/flash-toast";
import { Panel } from "~/components/ui/panel";
import { Toast } from "~/components/ui/toast";
import { FileRow } from "~/components/upload/file-row";
import { FileThumb } from "~/components/upload/file-thumb";
import { useIsDemo } from "~/hooks/use-is-demo";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { describeError } from "~/lib/describe-error";
import { readInboundEmailEnv, selfOrigin } from "~/lib/env.server";
import { readFlash } from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";
import {
	describeCount,
	formatCurrency,
	formatDate,
	formatReceiptDate,
} from "~/lib/format";
import {
	getOrCreateInboundAddress,
	inboundAddressString,
	rotateInboundAddress,
} from "~/lib/inbound-address.server";
import {
	dismissInboundEmail,
	dismissInboundEmails,
	listFailedInboundEmails,
	listScanningInboundEmails,
	resendEmailSource,
	retryInboundEmail,
	startNextRunAt,
} from "~/lib/inbound-email.server";
import {
	discardPendingReceipt,
	discardPendingReceipts,
	listPendingReceipts,
} from "~/lib/pending-receipt.server";
import {
	type FailedEmailRow,
	mapInboundEmailToFailedRow,
	mapInboundEmailToScanningRow,
	mapPendingReceiptToToReviewRow,
	type ScanningEmailRow,
	type ToReviewRow,
} from "~/lib/to-review-rows";

import type { Route } from "./+types/to-review";

/** One non-redirect action outcome: something went wrong, nothing was changed. */
function actionError(status: number) {
	return data(
		{ error: "That didn't go through. Nothing was changed. Try again." },
		{ status },
	);
}

/**
 * Every value of a repeated field, or null when any is missing or not text.
 * Capped well above a real queue so one post can't name an unbounded list.
 */
function readIds(formData: FormData, name: string): string[] | null {
	const values = formData.getAll(name);
	if (values.length === 0 || values.length > 500) return null;
	const ids = values.filter((value) => typeof value === "string");
	return ids.length === values.length ? ids : null;
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	// Never in the demo: loading this page is what creates an address, and mail
	// sent to the shared account would be scanned at our cost.
	const emailConfig = isDemoUser(user) ? null : readInboundEmailEnv();
	// "Receipt saved" from a review's plain Save that came back here, or a
	// warning from a review link that led nowhere.
	//
	// Created on this first view of the card, not at signup — most users may
	// never forward a receipt. `emailConfig` gates it: a deployment with no
	// receiving domain shows no card at all. None of these four depends on
	// another, so they all run concurrently.
	const [entries, failedEmails, scanningEmails, flash, inboundAddress] =
		await Promise.all([
			listPendingReceipts(user.id),
			listFailedInboundEmails(user.id, { request }),
			// One query with the line above, cached per request.
			listScanningInboundEmails(user.id, { request }),
			readFlash(request),
			emailConfig ? getOrCreateInboundAddress(user.id) : null,
		]);
	const address =
		emailConfig && inboundAddress
			? inboundAddressString(inboundAddress, emailConfig.INBOUND_EMAIL_DOMAIN)
			: null;

	return data(
		{
			rows: entries.map((entry) => mapPendingReceiptToToReviewRow(entry)),
			failedEmails: failedEmails.map((entry) =>
				mapInboundEmailToFailedRow(entry),
			),
			scanningEmails: scanningEmails.map((entry) =>
				mapInboundEmailToScanningRow(entry),
			),
			// Retry reads the email back from Resend, so it needs the same
			// config that received it.
			canRetry: emailConfig !== null,
			address,
			toast: flash.toast,
		},
		{ headers: flash.headers },
	);
}

export function meta({ loaderData }: Route.MetaArgs) {
	const count =
		(loaderData?.rows.length ?? 0) + (loaderData?.failedEmails.length ?? 0);
	return [
		{
			title:
				count > 0
					? `To review (${count}) · Receipts Scanner`
					: "To review · Receipts Scanner",
		},
	];
}

export async function action({ request, context }: Route.ActionArgs) {
	const user = context.get(userContext);
	if (request.method !== "POST") return actionError(405);

	const formData = await readFormData(request);
	const intent = formData.get("intent");

	if (intent === "replaceAddress") {
		await rotateInboundAddress(user.id);
		return { ok: true };
	}

	if (intent === "dismissEmail") {
		const emailId = formData.get("emailId");
		if (typeof emailId !== "string") return actionError(400);
		await dismissInboundEmail(emailId, user.id);
		return { ok: true };
	}

	if (intent === "retryEmail") {
		const emailId = formData.get("emailId");
		if (typeof emailId !== "string") return actionError(400);
		const config = readInboundEmailEnv();
		if (!config) return actionError(404);
		// Awaited, like an upload waits on its extraction: the row's spinner
		// runs until the new reviews (or the updated row) can be shown. A retry
		// already running elsewhere claims nothing here and is left to finish.
		try {
			await retryInboundEmail(
				emailId,
				user.id,
				resendEmailSource(config.RESEND_API_KEY),
				startNextRunAt(selfOrigin(request)),
			);
		} catch (err) {
			// Only the claim can throw — the run itself records its own
			// failures — so nothing was changed, and the row says so inline
			// rather than the whole page falling to the error boundary.
			console.error(`Couldn't retry inbound email: ${describeError(err)}`);
			return actionError(500);
		}
		return { ok: true };
	}

	if (intent === "dismissAllEmails") {
		const emailIds = readIds(formData, "emailId");
		if (!emailIds) return actionError(400);
		await dismissInboundEmails(emailIds, user.id);
		return { ok: true };
	}

	if (intent === "discardSelected") {
		const tokens = readIds(formData, "token");
		if (!tokens) return actionError(400);
		await discardPendingReceipts(tokens, user.id);
		return { ok: true };
	}

	if (intent !== "discard") return actionError(400);
	const token = formData.get("token");
	if (typeof token !== "string") return actionError(400);
	await discardPendingReceipt(token, user.id);
	return { ok: true };
}

function reviewUrl(token: string): string {
	return `/to-review/receipt?token=${encodeURIComponent(token)}`;
}

/**
 * "Scanned 15 Sept" — the year only once it isn't this one, since a review can
 * wait indefinitely. Read and printed in UTC, like `formatReceiptDate`, so the
 * server and the browser agree on the day and the year and hydration matches.
 */
function scannedLabel(iso: string): string {
	const date = new Date(iso);
	const sameYear = date.getUTCFullYear() === new Date().getUTCFullYear();
	return `Scanned ${formatDate(date, "en-GB", {
		day: "numeric",
		month: "short",
		year: sameYear ? undefined : "numeric",
		timeZone: "UTC",
	})}`;
}

/**
 * Nothing waiting. With an inbound address it's the other way in besides
 * Upload, so the empty state is built around it rather than leaving the
 * address in a rail beside an empty list.
 */
function ToReviewEmptyState({
	address,
	onReplaceAddress,
}: {
	address: string | null;
	onReplaceAddress: () => void;
}) {
	return (
		<div className="flex flex-col gap-4">
			<div className="rounded-box border border-hairline px-5 py-12 text-center">
				<p className="font-medium">You&apos;re all caught up</p>
				<p className="mx-auto mt-1 max-w-prose text-pretty text-sm text-base-content/70">
					{address
						? "Scan a receipt on Upload, or forward one to your receipts address below."
						: "Scan a receipt on Upload and it waits here until you review it."}
				</p>
				<Link
					to="/upload"
					className={`btn btn-sm mt-4 ${address ? "btn-outline" : "btn-primary"}`}
				>
					Go to Upload
				</Link>
			</div>
			{address && <AddressCard email={address} onReplace={onReplaceAddress} />}
		</div>
	);
}

/** The line under the page title. */
function summaryLine(count: number): string {
	return count > 0
		? `${describeCount(count, "receipt")} waiting. They count towards your spending once reviewed.`
		: "Scanned and emailed receipts wait here until you review them.";
}

/** "Emailed from x@y.com" — the second detail line, email rows only. */
function emailedLabel(row: ToReviewRow): string {
	return row.sourceFrom ? `Emailed from ${row.sourceFrom}` : "Emailed";
}

function ToReviewRowItem({
	row,
	onDiscard,
	primary,
	selection,
}: {
	row: ToReviewRow;
	/** Omitted in the demo, where nothing can be discarded. */
	onDiscard?: (token: string) => void;
	/** Present when the list offers bulk select (two or more rows). */
	selection?: { checked: boolean; onChange: (checked: boolean) => void };
	/**
	 * A lone row's Review is the page's main action; with two or more, "Review
	 * all" in the header is, and each row's Review steps back to outline.
	 */
	primary: boolean;
}) {
	// Line one is the receipt itself — when it was bought, how many lines —
	// then how long it has been waiting; line two is only the email
	// provenance, kept separate so it doesn't get lost in a longer joined
	// string. Each part is glued with no-break spaces so a narrow row wraps
	// between parts, never inside a date ("Scanned 17 / Sept").
	const lineOne = [
		formatReceiptDate(row.transactionDate),
		describeCount(row.itemCount, "item"),
		scannedLabel(row.createdAt),
	]
		.map((part) => part.replaceAll(" ", "\u00a0"))
		.join(" · ");
	const title = `${row.store} · ${formatCurrency(row.totalCents, row.currency)}`;

	return (
		<FileRow
			align="center"
			mono={false}
			rowLink
			thumb={
				// Grouped so the box sits as close to its thumb as "Select all"'s
				// box does to its label, not a full row gap away.
				<div className="flex shrink-0 items-center">
					{selection && (
						// Ticks from the row's edge up to the thumb, and past the box
						// above and below: a near miss must not open the review.
						<label className="relative z-10 -my-4 -ml-5 flex cursor-pointer items-center self-stretch pr-3 pl-5">
							<input
								type="checkbox"
								className="checkbox checkbox-sm"
								aria-label={`Select ${title}`}
								checked={selection.checked}
								onChange={(e) => selection.onChange(e.target.checked)}
							/>
						</label>
					)}
					<FileThumb
						size="xl"
						lazy
						thumbnailUrl={row.previewUrl}
						label={row.fileLabel}
					/>
				</div>
			}
			title={title}
			badges={
				row.inProgress || row.totalsMismatch ? (
					<>
						{row.inProgress && <Badge tone="info">In progress</Badge>}
						{row.totalsMismatch && (
							<Badge tone="warning">Totals don&apos;t match</Badge>
						)}
					</>
				) : undefined
			}
			detail={
				<>
					<span>{lineOne}</span>
					{row.source === "email" && (
						<>
							<br />
							<span className="inline-flex items-center gap-1">
								<EnvelopeIcon aria-hidden className="h-4 w-4 shrink-0" />
								{emailedLabel(row)}
							</span>
						</>
					)}
				</>
			}
			action={
				<div className="flex items-center gap-2">
					{onDiscard && (
						<button
							type="button"
							// `before` takes the tap area 8px past the button, up to
							// Review's edge: a near miss must not open the review.
							className="btn btn-ghost btn-sm relative z-10 text-error before:absolute before:-inset-2 before:content-['']"
							onClick={() => onDiscard(row.token)}
						>
							Discard
						</button>
					)}
					<Link
						className={`btn btn-sm row-link ${primary ? "btn-primary" : "btn-outline"}`}
						to={reviewUrl(row.token)}
					>
						Review
						<span className="sr-only">
							{" "}
							{row.store}, {formatReceiptDate(row.transactionDate)}
						</span>
					</Link>
				</div>
			}
		/>
	);
}

/**
 * The bar above a queue of two or more: select all on the left (aligned with
 * the rows' own checkboxes), "Discard selected" on the right. The button stays
 * put, disabled, with nothing selected, so the bar doesn't jump as the first
 * box is ticked.
 */
function SelectionBar({
	total,
	selected,
	onSelectAll,
	onDiscardSelected,
}: {
	total: number;
	selected: number;
	onSelectAll: (checked: boolean) => void;
	onDiscardSelected: () => void;
}) {
	const selectAllRef = useRef<HTMLInputElement>(null);
	const some = selected > 0 && selected < total;
	useEffect(() => {
		if (selectAllRef.current) selectAllRef.current.indeterminate = some;
	}, [some]);

	return (
		<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-hairline border-b px-5 py-2">
			<label className="flex cursor-pointer items-center gap-3 text-sm">
				<input
					ref={selectAllRef}
					type="checkbox"
					className="checkbox checkbox-sm"
					checked={selected === total}
					onChange={(e) => onSelectAll(e.target.checked)}
				/>
				Select all
			</label>
			<div className="flex items-center gap-3">
				<output className="text-base-content/70 text-xs">
					{selected > 0 ? `${selected} selected` : ""}
				</output>
				<button
					type="button"
					// `text-error` would beat daisyUI's disabled tint, so it only
					// goes on once there's something to discard.
					className={`btn btn-ghost btn-sm ${selected > 0 ? "text-error" : ""}`}
					onClick={onDiscardSelected}
					disabled={selected === 0}
				>
					Discard selected
				</button>
			</div>
		</div>
	);
}

/**
 * The action's `{ error }` once a fetcher has settled on one. Hidden while a
 * retry is in flight, so a second identical failure visibly drops out and
 * back in rather than looking like the first one still sitting there.
 */
function settledError(fetcher: {
	state: string;
	data?: Route.ComponentProps["actionData"];
}): string | null {
	return fetcher.state === "idle" && fetcher.data && "error" in fetcher.data
		? fetcher.data.error
		: null;
}

/**
 * A sentence as it is; parts joined with " · ", each glued with no-break
 * spaces so a narrow row wraps between parts, never inside one — the same
 * rule as a receipt row's details.
 */
function reasonLine(parts: string[]): string {
	if (parts.length === 1) return parts[0];
	return parts.map((part) => part.replaceAll(" ", "\u00a0")).join(" · ");
}

/**
 * Stands where a receipt row has its photo: an email has none, so the
 * same-sized tile carries what it is instead.
 */
function EmailTile() {
	return (
		<div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-field border border-hairline bg-wash">
			<EnvelopeIcon aria-hidden className="h-6 w-6 text-base-content/70" />
		</div>
	);
}

function FailedEmailRowItem({
	row,
	canRetry,
	canDismiss,
	dismissingAll,
}: {
	row: FailedEmailRow;
	canRetry: boolean;
	canDismiss: boolean;
	dismissingAll: boolean;
}) {
	// Its own fetchers, so two quick dismisses both land — a second navigation
	// would cancel the first. A failure shows in the row itself, not a toast:
	// with several rows in flight, their toasts would pile up in one corner.
	const fetcher = useFetcher<typeof action>();
	const retry = useFetcher<typeof action>();
	const retrying = retry.state !== "idle";
	const busy = dismissingAll || retrying || fetcher.state !== "idle";
	// `FileRow` spaces out any children it gets, so there's one error slot,
	// and it belongs to whichever button was pressed last — each fetcher keeps
	// its own old error until it runs again.
	const [lastPressed, setLastPressed] = useState<"dismiss" | "retry">(
		"dismiss",
	);
	let error: string | null = null;
	if (lastPressed === "dismiss" && settledError(fetcher)) {
		error = "Couldn't dismiss that email. Try again.";
	} else if (lastPressed === "retry" && settledError(retry)) {
		error = "Couldn't retry that email. Try again.";
	}

	return (
		<FileRow
			align="center"
			mono={false}
			thumb={<EmailTile />}
			title={row.from}
			badges={
				row.partial ? (
					<Badge tone="warning">Partly scanned</Badge>
				) : row.nothingToScan ? (
					<Badge tone="danger">Nothing to scan</Badge>
				) : (
					<Badge tone="danger">Not scanned</Badge>
				)
			}
			detail={
				<>
					<span className="text-pretty">{reasonLine(row.reason)}</span>
					{row.subject && (
						<>
							<br />
							<span>{row.subject}</span>
						</>
					)}
					{row.preview && (
						<details className="mt-1">
							<summary className="cursor-pointer text-base-content/70">
								Show message
							</summary>
							{/* Plain text only: it is someone else's mail, so it is never
							    parsed as HTML or turned into links. */}
							<p className="mt-1 whitespace-pre-wrap text-pretty [overflow-wrap:anywhere]">
								{row.preview}
							</p>
						</details>
					)}
				</>
			}
			action={
				<div className="flex items-center gap-2">
					{canDismiss && (
						<fetcher.Form
							method="post"
							onSubmit={() => setLastPressed("dismiss")}
						>
							<input type="hidden" name="emailId" value={row.id} />
							<button
								type="submit"
								name="intent"
								value="dismissEmail"
								className="btn btn-ghost btn-sm"
								disabled={busy}
							>
								Dismiss
							</button>
						</fetcher.Form>
					)}
					{canRetry && row.retryable && (
						<retry.Form method="post" onSubmit={() => setLastPressed("retry")}>
							<input type="hidden" name="emailId" value={row.id} />
							<button
								type="submit"
								name="intent"
								value="retryEmail"
								className="btn btn-outline btn-sm"
								disabled={busy}
							>
								{retrying && (
									<span className="loading loading-spinner loading-xs" />
								)}
								{retrying ? "Retrying…" : "Retry"}
							</button>
						</retry.Form>
					)}
				</div>
			}
		>
			{error && (
				<p role="alert" className="text-error text-sm">
					{error}
				</p>
			)}
		</FileRow>
	);
}

/** Emails that arrived with nothing (or not everything) scanned, each dismissible, plus Dismiss all. */
function NeedsAttentionPanel({
	emails,
	canRetry,
	canDismiss,
}: {
	emails: FailedEmailRow[];
	canRetry: boolean;
	/** False in the demo, where nothing can be changed. */
	canDismiss: boolean;
}) {
	const dismissAll = useFetcher<typeof action>();
	const [errorDismissed, setErrorDismissed] = useState(false);
	const error = errorDismissed ? null : settledError(dismissAll);
	const dismissingAll = dismissAll.state !== "idle";
	const dismissAllRef = useRef<HTMLFormElement>(null);
	const formId = useId();

	return (
		<>
			{canDismiss && (
				<>
					{/* Outside the panel: its header's meta slot is a `<span>`, no place
			    for a `<form>`. Sends the ids this page listed, not "every failed
			    email", so one that fails after the page loads isn't hidden unseen. */}
					<dismissAll.Form
						ref={dismissAllRef}
						id={formId}
						hidden
						method="post"
						onSubmit={() => setErrorDismissed(false)}
					>
						<input type="hidden" name="intent" value="dismissAllEmails" />
						{emails.map((row) => (
							<input key={row.id} type="hidden" name="emailId" value={row.id} />
						))}
					</dismissAll.Form>
				</>
			)}
			{error && (
				<Toast
					tone="error"
					picture="torn"
					title="Couldn't dismiss those emails"
					action={{
						label: "Try again",
						onClick: () => dismissAllRef.current?.requestSubmit(),
					}}
					onDismiss={() => setErrorDismissed(true)}
				/>
			)}
			<Panel
				// Neutral, like the receipts list below it: each row's badge
				// carries the status, so a tinted panel would only make the
				// text harder to read.
				title="Needs attention"
				meta={
					canDismiss &&
					emails.length > 1 && (
						<button
							type="submit"
							form={formId}
							className="btn btn-ghost btn-xs"
							disabled={dismissingAll}
						>
							{dismissingAll && (
								<span className="loading loading-spinner loading-xs" />
							)}
							Dismiss all
						</button>
					)
				}
				divided
			>
				{emails.map((row) => (
					<FailedEmailRowItem
						key={row.id}
						row={row}
						canRetry={canRetry}
						canDismiss={canDismiss}
						dismissingAll={dismissingAll}
					/>
				))}
			</Panel>
		</>
	);
}

/**
 * Emails whose attachments are still being scanned — just arrived, or with
 * more than one run scans, handed from run to run. Nothing to do but wait, so
 * no buttons: the page refreshes while any are listed (see
 * `useRefreshWhileScanning`), and each moves on to done or Needs attention.
 */
function ScanningPanel({ emails }: { emails: ScanningEmailRow[] }) {
	return (
		<Panel title="Still scanning" divided>
			{emails.map((row) => (
				<FileRow
					key={row.id}
					align="center"
					mono={false}
					thumb={<EmailTile />}
					title={row.from}
					badges={
						<Badge
							tone="neutral"
							icon={<span className="loading loading-spinner loading-xs" />}
						>
							Scanning…
						</Badge>
					}
					detail={
						(row.progress || row.subject) && (
							<>
								{row.progress && <span>{row.progress}</span>}
								{row.progress && row.subject && <br />}
								{row.subject && <span>{row.subject}</span>}
							</>
						)
					}
				/>
			))}
		</Panel>
	);
}

/**
 * How often the page checks on emails still scanning. One run takes a minute
 * or two, so a new batch of reviews shows up soon after it lands.
 */
const SCANNING_REFRESH_MS = 15_000;

/**
 * Reloads the page's data every {@link SCANNING_REFRESH_MS} while an email is
 * still scanning, and at once when the tab comes back into view. Skipped
 * while hidden or offline — a reload that can't reach the server would swap
 * the page for the error screen. Ends by itself: a scanning email is done,
 * failed, or past the stale window within minutes.
 */
function useRefreshWhileScanning(scanning: boolean) {
	const { revalidate, state } = useRevalidator();
	useEffect(() => {
		// Waits out a reload already in flight; this runs again when it ends.
		if (!scanning || state !== "idle") return;
		const refresh = () => {
			if (document.visibilityState === "visible" && navigator.onLine) {
				revalidate();
			}
		};
		const timer = window.setInterval(refresh, SCANNING_REFRESH_MS);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [scanning, state, revalidate]);
}

/*
 * The three confirm dialogs below each own a fetcher and are mounted only
 * while open, so every opening starts with a fresh one — no error left over
 * from the last attempt. None of them closes itself on success: the parent
 * mounts each only while the thing it acts on is still on the page, so the
 * revalidation that drops a discarded row, or brings back a new address,
 * unmounts it. A failure changes nothing, so the dialog stays for a retry.
 */

function DiscardReceiptDialog({
	row,
	onCancel,
}: {
	row: ToReviewRow;
	onCancel: () => void;
}) {
	const fetcher = useFetcher<typeof action>();
	const formId = useId();
	return (
		<>
			<fetcher.Form id={formId} method="post" hidden>
				<input type="hidden" name="intent" value="discard" />
				<input type="hidden" name="token" value={row.token} />
			</fetcher.Form>
			<DiscardDialog
				open
				storeName={row.store}
				transactionDate={row.transactionDate}
				totalPaidCents={row.totalCents}
				currency={row.currency}
				itemCount={row.itemCount}
				previewUrl={row.previewUrl}
				onCancel={onCancel}
				formId={formId}
				isSaving={fetcher.state !== "idle"}
				error={settledError(fetcher)}
			/>
		</>
	);
}

function DiscardSelectedDialog({
	receipts,
	onCancel,
}: {
	receipts: ToReviewRow[];
	onCancel: () => void;
}) {
	const fetcher = useFetcher<typeof action>();
	const formId = useId();
	return (
		<>
			<fetcher.Form id={formId} method="post" hidden>
				<input type="hidden" name="intent" value="discardSelected" />
				{receipts.map((row) => (
					<input key={row.token} type="hidden" name="token" value={row.token} />
				))}
			</fetcher.Form>
			<BulkDiscardDialog
				open
				receipts={receipts}
				onCancel={onCancel}
				formId={formId}
				isSaving={fetcher.state !== "idle"}
				error={settledError(fetcher)}
			/>
		</>
	);
}

function ReplaceAddressConfirm({
	email,
	onCancel,
}: {
	email: string;
	onCancel: () => void;
}) {
	const fetcher = useFetcher<typeof action>();
	const formId = useId();
	return (
		<>
			<fetcher.Form id={formId} method="post" hidden>
				<input type="hidden" name="intent" value="replaceAddress" />
			</fetcher.Form>
			<ReplaceAddressDialog
				open
				email={email}
				onCancel={onCancel}
				formId={formId}
				isReplacing={fetcher.state !== "idle"}
				error={
					settledError(fetcher) && "Couldn't replace your address. Try again."
				}
			/>
		</>
	);
}

export default function ToReview({ loaderData }: Route.ComponentProps) {
	const { rows, failedEmails, scanningEmails, address, canRetry } = loaderData;
	useRefreshWhileScanning(scanningEmails.length > 0);
	const [discardToken, setDiscardToken] = useState<string | null>(null);
	// The address the replace dialog was opened for — see the note above
	// `DiscardReceiptDialog`: a new one coming back closes it.
	const [replacingAddress, setReplacingAddress] = useState<string | null>(null);
	const [selectedTokens, setSelectedTokens] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	// A snapshot taken when the dialog opens, so it keeps listing what it's
	// about to discard rather than following the live selection.
	const [bulkDiscardRows, setBulkDiscardRows] = useState<ToReviewRow[] | null>(
		null,
	);

	// Kept in the list's order, and only rows still here — a token discarded
	// on its own, in bulk, or by another tab drops out of the selection with
	// its row.
	const selectedRows = rows.filter((row) => selectedTokens.has(row.token));
	const demo = useIsDemo();
	// Selecting is only for discarding, which the demo can't do.
	const bulkSelect = rows.length > 1 && !demo;

	function toggleSelected(token: string, checked: boolean) {
		setSelectedTokens((prev) => {
			const next = new Set(prev);
			if (checked) next.add(token);
			else next.delete(token);
			return next;
		});
	}

	function openDiscardSelected() {
		// One receipt gets the usual dialog, with its photo and item count.
		if (selectedRows.length === 1) {
			setDiscardToken(selectedRows[0].token);
			return;
		}
		setBulkDiscardRows(selectedRows);
	}

	const discarding = rows.find((row) => row.token === discardToken);
	const bulkDiscardOpen =
		bulkDiscardRows?.some((snapshot) =>
			rows.some((row) => row.token === snapshot.token),
		) ?? false;
	const openReplace = () => setReplacingAddress(address);
	// The address sits in a side rail beside the queue (below it on mobile);
	// with nothing queued the empty state carries it instead.
	const hasRail = address !== null && rows.length > 0;

	return (
		<div className={`mx-auto ${hasRail ? "max-w-5xl" : "max-w-3xl"}`}>
			<FlashToast toast={loaderData.toast} />

			<header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
				<div className="min-w-0">
					<h1 className="font-semibold text-2xl tracking-tight">To review</h1>
					<p className="text-pretty text-base-content/70 text-sm">
						{summaryLine(rows.length)}
					</p>
				</div>
				{/* Opens the oldest; its "Save and next" walks the rest. One row
				    already has its own Review button. */}
				{rows.length > 1 && (
					<Link
						className="btn btn-primary btn-sm"
						to={reviewUrl(rows[0].token)}
					>
						Review all
					</Link>
				)}
			</header>

			<div
				className={
					hasRail ? "grid items-start gap-4 lg:grid-cols-3" : undefined
				}
			>
				<div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
					{failedEmails.length > 0 && (
						<NeedsAttentionPanel
							emails={failedEmails}
							canRetry={canRetry}
							canDismiss={!demo}
						/>
					)}

					{scanningEmails.length > 0 && (
						<ScanningPanel emails={scanningEmails} />
					)}

					{rows.length === 0 ? (
						<ToReviewEmptyState
							address={address}
							onReplaceAddress={openReplace}
						/>
					) : (
						<Panel>
							{bulkSelect && (
								<SelectionBar
									total={rows.length}
									selected={selectedRows.length}
									onSelectAll={(checked) =>
										setSelectedTokens(
											new Set(checked ? rows.map((row) => row.token) : []),
										)
									}
									onDiscardSelected={openDiscardSelected}
								/>
							)}
							{/* Rows round off with the panel: the last always, the first
							    when no selection bar sits above it. */}
							<ul className="divide-y divide-hairline-soft *:last:rounded-b-box first:*:first:rounded-t-box">
								{rows.map((row) => (
									<ToReviewRowItem
										key={row.token}
										row={row}
										onDiscard={demo ? undefined : setDiscardToken}
										primary={rows.length === 1}
										selection={
											bulkSelect
												? {
														checked: selectedTokens.has(row.token),
														onChange: (checked) =>
															toggleSelected(row.token, checked),
													}
												: undefined
										}
									/>
								))}
							</ul>
						</Panel>
					)}
				</div>

				{hasRail && address && (
					<aside
						aria-label="Forward receipts by email"
						className="lg:sticky lg:top-20"
					>
						<AddressCard email={address} onReplace={openReplace} />
					</aside>
				)}
			</div>

			{discarding && (
				<DiscardReceiptDialog
					key={discarding.token}
					row={discarding}
					onCancel={() => setDiscardToken(null)}
				/>
			)}

			{bulkDiscardRows && bulkDiscardOpen && (
				<DiscardSelectedDialog
					receipts={bulkDiscardRows}
					onCancel={() => setBulkDiscardRows(null)}
				/>
			)}

			{address && replacingAddress === address && (
				<ReplaceAddressConfirm
					email={address}
					onCancel={() => setReplacingAddress(null)}
				/>
			)}
		</div>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Couldn't load your receipts to review"
			description="Your reviews are safe — only this page failed to load. Try again in a moment."
			to="/to-review"
			label="Reload"
		/>
	);
}
