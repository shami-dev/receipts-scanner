import { useEffect, useRef, useState } from "react";
import {
	data,
	Link,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { EnvelopeIcon } from "~/components/icons";
import { DiscardDialog } from "~/components/review/discard-dialog";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { AddressCard } from "~/components/to-review/address-card";
import { ReplaceAddressDialog } from "~/components/to-review/replace-address-dialog";
import { Badge } from "~/components/ui/badge";
import { Panel } from "~/components/ui/panel";
import { Toast } from "~/components/ui/toast";
import { FileRow } from "~/components/upload/file-row";
import { FileThumb } from "~/components/upload/file-thumb";
import { readInboundEmailEnv } from "~/lib/env.server";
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
	listFailedInboundEmails,
} from "~/lib/inbound-email.server";
import {
	discardPendingReceipt,
	listPendingReceipts,
} from "~/lib/pending-receipt.server";
import { requireUser } from "~/lib/require-user.server";
import {
	type FailedEmailRow,
	mapInboundEmailToFailedRow,
	mapPendingReceiptToToReviewRow,
	type ToReviewRow,
} from "~/lib/to-review-rows";

import type { Route } from "./+types/to-review";

/** One non-redirect action outcome: something went wrong, nothing was changed. */
function actionError(status: number) {
	return data(
		{ error: "Something went wrong. Nothing was changed. Please try again." },
		{ status },
	);
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const emailConfig = readInboundEmailEnv();
	const [entries, failedEmails] = await Promise.all([
		listPendingReceipts(user.id, { request }),
		listFailedInboundEmails(user.id, { request }),
	]);

	// Created on this first view of the card, not at signup — most users may
	// never forward a receipt. `emailConfig` gates it: a deployment with no
	// receiving domain shows no card at all.
	const address = emailConfig
		? inboundAddressString(
				await getOrCreateInboundAddress(user.id),
				emailConfig.INBOUND_EMAIL_DOMAIN,
			)
		: null;

	return {
		rows: entries.map((entry) => mapPendingReceiptToToReviewRow(entry)),
		failedEmails: failedEmails.map((entry) =>
			mapInboundEmailToFailedRow(entry),
		),
		address,
	};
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

export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);
	if (request.method !== "POST") return actionError(405);

	const formData = await request.formData();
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
}: {
	row: ToReviewRow;
	onDiscard: (token: string) => void;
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

	return (
		<FileRow
			align="center"
			mono={false}
			thumb={
				<FileThumb
					size="xl"
					lazy
					thumbnailUrl={row.previewUrl}
					label={row.fileLabel}
				/>
			}
			title={`${row.store} · ${formatCurrency(row.totalCents, row.currency)}`}
			badges={
				row.totalsMismatch ? (
					<Badge tone="warning">Totals don&apos;t match</Badge>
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
					<button
						type="button"
						className="btn btn-ghost btn-sm text-error"
						onClick={() => onDiscard(row.token)}
					>
						Discard
					</button>
					<Link
						className={`btn btn-sm ${primary ? "btn-primary" : "btn-outline"}`}
						to={reviewUrl(row.token)}
					>
						Review
					</Link>
				</div>
			}
		/>
	);
}

function FailedEmailRowItem({
	row,
	onDismiss,
	isDismissing,
}: {
	row: FailedEmailRow;
	onDismiss: (id: string) => void;
	isDismissing: boolean;
}) {
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
			<Badge tone="danger">Nothing to scan</Badge>
			<p className="min-w-0 grow text-sm">{row.message}</p>
			<button
				type="button"
				className="btn btn-ghost btn-sm shrink-0"
				onClick={() => onDismiss(row.id)}
				disabled={isDismissing}
			>
				Dismiss
			</button>
		</li>
	);
}

export default function ToReview({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { rows, failedEmails, address } = loaderData;
	const navigation = useNavigation();
	const submit = useSubmit();
	const [discardToken, setDiscardToken] = useState<string | null>(null);
	const [discardError, setDiscardError] = useState(false);
	const [replaceOpen, setReplaceOpen] = useState(false);
	const [replaceError, setReplaceError] = useState(false);
	const [dismissError, setDismissError] = useState(false);
	const [searchParams, setSearchParams] = useSearchParams();
	// `?missing=1` — a review link led nowhere (`/to-review/receipt` redirects here
	// when its token is missing or gone). `?saved=1` — a review's plain Save,
	// which comes back here while other receipts are still waiting. Captured
	// into state once and stripped straight back off the URL, so a plain
	// refresh doesn't pin the toast.
	const [showMissingToast, setShowMissingToast] = useState(
		() => searchParams.get("missing") === "1",
	);
	const [showSavedToast, setShowSavedToast] = useState(
		() => searchParams.get("saved") === "1",
	);
	// Runs once, off the URL this route mounted with.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (searchParams.has("missing") || searchParams.has("saved")) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("missing");
					next.delete("saved");
					return next;
				},
				{ replace: true },
			);
		}
	}, []);

	const submittedIntent =
		navigation.state !== "idle" ? navigation.formData?.get("intent") : null;
	const isDiscarding = submittedIntent === "discard";
	const isReplacing = submittedIntent === "replaceAddress";
	const dismissingEmailId =
		submittedIntent === "dismissEmail"
			? String(navigation.formData?.get("emailId") ?? "")
			: null;

	// Every one of discard / replace / dismiss reloads this same route rather
	// than redirecting away, so its dialog (or its own error toast) only
	// resolves once that round trip lands *and* succeeded — on a failure it
	// stays open so the user can retry rather than losing the change silently.
	const wasDiscarding = useRef(false);
	useEffect(() => {
		if (isDiscarding) {
			wasDiscarding.current = true;
			return;
		}
		if (!wasDiscarding.current) return;
		wasDiscarding.current = false;
		if (actionData && "error" in actionData) {
			setDiscardError(true);
			return;
		}
		setDiscardToken(null);
	}, [isDiscarding, actionData]);

	const wasReplacing = useRef(false);
	useEffect(() => {
		if (isReplacing) {
			wasReplacing.current = true;
			return;
		}
		if (!wasReplacing.current) return;
		wasReplacing.current = false;
		if (actionData && "error" in actionData) {
			setReplaceError(true);
			return;
		}
		setReplaceOpen(false);
	}, [isReplacing, actionData]);

	const wasDismissing = useRef(false);
	useEffect(() => {
		if (dismissingEmailId !== null) {
			wasDismissing.current = true;
			return;
		}
		if (!wasDismissing.current) return;
		wasDismissing.current = false;
		if (actionData && "error" in actionData) setDismissError(true);
	}, [dismissingEmailId, actionData]);

	function handleConfirmDiscard() {
		if (!discardToken) return;
		const fd = new FormData();
		fd.set("intent", "discard");
		fd.set("token", discardToken);
		submit(fd, { method: "post" });
	}

	function openDiscard(token: string) {
		setDiscardError(false);
		setDiscardToken(token);
	}

	function handleConfirmReplace() {
		const fd = new FormData();
		fd.set("intent", "replaceAddress");
		submit(fd, { method: "post" });
	}

	function handleDismissEmail(emailId: string) {
		setDismissError(false);
		const fd = new FormData();
		fd.set("intent", "dismissEmail");
		fd.set("emailId", emailId);
		submit(fd, { method: "post" });
	}

	const discarding = rows.find((row) => row.token === discardToken);
	// The address sits in a side rail beside the queue (below it on mobile);
	// with nothing queued the empty state carries it instead.
	const hasRail = address !== null && rows.length > 0;

	return (
		<div className={`mx-auto ${hasRail ? "max-w-5xl" : "max-w-3xl"}`}>
			{showSavedToast && (
				<Toast tone="success" onDismiss={() => setShowSavedToast(false)}>
					Receipt saved. It counts towards your spending from now on.
				</Toast>
			)}
			{showMissingToast && (
				<Toast tone="warning" onDismiss={() => setShowMissingToast(false)}>
					We couldn&apos;t find that review — it may have been saved or
					discarded.
				</Toast>
			)}
			{discardError && (
				<Toast tone="error" onDismiss={() => setDiscardError(false)}>
					{actionData && "error" in actionData
						? actionData.error
						: "Something went wrong. Nothing was discarded. Please try again."}
				</Toast>
			)}
			{replaceError && (
				<Toast tone="error" onDismiss={() => setReplaceError(false)}>
					Couldn&apos;t replace your address. Please try again.
				</Toast>
			)}
			{dismissError && (
				<Toast tone="error" onDismiss={() => setDismissError(false)}>
					Couldn&apos;t dismiss that email. Please try again.
				</Toast>
			)}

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
						<Panel tone="error" title="Needs attention" divided>
							{failedEmails.map((row) => (
								<FailedEmailRowItem
									key={row.id}
									row={row}
									onDismiss={handleDismissEmail}
									isDismissing={dismissingEmailId === row.id}
								/>
							))}
						</Panel>
					)}

					{rows.length === 0 ? (
						<ToReviewEmptyState
							address={address}
							onReplaceAddress={() => setReplaceOpen(true)}
						/>
					) : (
						<Panel divided>
							{rows.map((row) => (
								<ToReviewRowItem
									key={row.token}
									row={row}
									onDiscard={openDiscard}
									primary={rows.length === 1}
								/>
							))}
						</Panel>
					)}
				</div>

				{hasRail && address && (
					<aside
						aria-label="Forward receipts by email"
						className="lg:sticky lg:top-4"
					>
						<AddressCard
							email={address}
							onReplace={() => setReplaceOpen(true)}
						/>
					</aside>
				)}
			</div>

			{discarding && (
				<DiscardDialog
					open={discardToken !== null}
					storeName={discarding.store}
					transactionDate={discarding.transactionDate}
					totalPaidCents={discarding.totalCents}
					currency={discarding.currency}
					itemCount={discarding.itemCount}
					previewUrl={discarding.previewUrl}
					onCancel={() => setDiscardToken(null)}
					onConfirm={handleConfirmDiscard}
					isSaving={isDiscarding}
				/>
			)}

			{address && (
				<ReplaceAddressDialog
					open={replaceOpen}
					email={address}
					onCancel={() => setReplaceOpen(false)}
					onConfirm={handleConfirmReplace}
					isReplacing={isReplacing}
				/>
			)}
		</div>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load your receipts to review"
			description="Your reviews are safe — only this page failed to load. Try again in a moment."
			to="/to-review"
			label="Reload"
		/>
	);
}
