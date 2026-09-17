import { useEffect, useRef, useState } from "react";
import {
	data,
	Link,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { DiscardDialog } from "~/components/review/discard-dialog";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Panel } from "~/components/ui/panel";
import { StatusBadge } from "~/components/ui/status-badge";
import { Toast } from "~/components/ui/toast";
import { FileRow } from "~/components/upload/file-row";
import { FileThumb } from "~/components/upload/file-thumb";
import { describeCount, formatCurrency, formatDate } from "~/lib/format";
import { type InboxRow, mapPendingReceiptToInboxRow } from "~/lib/inbox-rows";
import {
	discardPendingReceipt,
	listPendingReceipts,
} from "~/lib/pending-receipt.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/inbox";

/** One non-redirect action outcome: something went wrong, nothing was discarded. */
function actionError(status: number) {
	return data(
		{ error: "Something went wrong. Nothing was discarded. Please try again." },
		{ status },
	);
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const entries = await listPendingReceipts(user.id, { request });
	return {
		rows: entries.map((entry) => mapPendingReceiptToInboxRow(entry)),
	};
}

export function meta({ loaderData }: Route.MetaArgs) {
	const count = loaderData?.rows.length ?? 0;
	return [
		{
			title:
				count > 0
					? `Inbox (${count}) · Receipts Scanner`
					: "Inbox · Receipts Scanner",
		},
	];
}

export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);
	if (request.method !== "POST") return actionError(405);

	const formData = await request.formData();
	const token = formData.get("token");
	if (typeof token !== "string") return actionError(400);

	await discardPendingReceipt(token, user.id);
	return { ok: true };
}

function reviewUrl(token: string): string {
	return `/inbox/review?token=${encodeURIComponent(token)}`;
}

/** "Scanned 15 Sept" — drops the year, since a 30-day queue never spans one. */
function scannedLabel(iso: string): string {
	return `Scanned ${formatDate(new Date(iso), "en-GB", { day: "numeric", month: "short" })}`;
}

function InboxEmptyState() {
	return (
		<div className="rounded-box border border-hairline px-5 py-14 text-center">
			<p className="font-medium">Nothing waiting for review</p>
			<p className="mt-1 text-sm text-base-content/70">
				Scanned receipts land here until you review them.
			</p>
			<Link to="/upload" className="btn btn-primary btn-sm mt-4">
				Go to Upload
			</Link>
		</div>
	);
}

function InboxRowItem({
	row,
	onDiscard,
}: {
	row: InboxRow;
	onDiscard: (token: string) => void;
}) {
	const detailParts = [
		describeCount(row.itemCount, "item"),
		scannedLabel(row.createdAt),
	];
	if (row.needsReviewCount > 0) {
		detailParts.push(`${row.needsReviewCount} need a look`);
	}
	if (row.expiresSoon) {
		detailParts.push(
			row.expiresInDays <= 0
				? "expires today"
				: `expires in ${describeCount(row.expiresInDays, "day")}`,
		);
	}

	return (
		<FileRow
			align="center"
			mono={false}
			thumb={
				<FileThumb
					size="md"
					thumbnailUrl={row.previewUrl}
					label={row.fileLabel}
				/>
			}
			title={`${row.store} · ${formatCurrency(row.totalCents, row.currency)}`}
			badges={<StatusBadge tone="warning">Needs review</StatusBadge>}
			detail={detailParts.join(" · ")}
			action={
				<div className="flex items-center gap-2">
					<button
						type="button"
						className="btn btn-outline btn-sm"
						onClick={() => onDiscard(row.token)}
					>
						Discard
					</button>
					<Link className="btn btn-primary btn-sm" to={reviewUrl(row.token)}>
						Review
					</Link>
				</div>
			}
		/>
	);
}

export default function Inbox({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { rows } = loaderData;
	const navigation = useNavigation();
	const submit = useSubmit();
	const [discardToken, setDiscardToken] = useState<string | null>(null);
	const [discardError, setDiscardError] = useState(false);
	const [searchParams, setSearchParams] = useSearchParams();
	// `?expired=1` — a review link led nowhere (`/inbox/review` redirects here
	// when its token is missing or gone). Captured into state once and stripped
	// straight back off the URL, so a plain refresh doesn't pin the toast.
	const [showExpiredToast, setShowExpiredToast] = useState(
		() => searchParams.get("expired") === "1",
	);
	// Runs once, off the URL this route mounted with.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (searchParams.has("expired")) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("expired");
					return next;
				},
				{ replace: true },
			);
		}
	}, []);

	const isDiscarding =
		navigation.state !== "idle" && navigation.formMethod === "POST";

	// The discard action reloads this same route rather than redirecting away,
	// so the dialog only closes itself once that round trip lands *and*
	// succeeded — on a failure it stays open (with a toast) so the user can
	// retry rather than losing the row silently.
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

	function handleConfirmDiscard() {
		if (!discardToken) return;
		const fd = new FormData();
		fd.set("token", discardToken);
		submit(fd, { method: "post" });
	}

	function openDiscard(token: string) {
		setDiscardError(false);
		setDiscardToken(token);
	}

	const discarding = rows.find((row) => row.token === discardToken);

	return (
		<div className="mx-auto max-w-3xl">
			{showExpiredToast && (
				<Toast tone="warning" onDismiss={() => setShowExpiredToast(false)}>
					We couldn&apos;t find that review — it may have been saved, discarded
					or expired.
				</Toast>
			)}
			{discardError && (
				<Toast tone="error" onDismiss={() => setDiscardError(false)}>
					{actionData && "error" in actionData
						? actionData.error
						: "Something went wrong. Nothing was discarded. Please try again."}
				</Toast>
			)}
			{rows.length === 0 ? (
				<InboxEmptyState />
			) : (
				<Panel
					tone="warning"
					title={`To review · ${rows.length}`}
					meta={
						<Link to={reviewUrl(rows[0].token)} className="link link-hover">
							Review all
						</Link>
					}
					divided
				>
					{rows.map((row) => (
						<InboxRowItem key={row.token} row={row} onDiscard={openDiscard} />
					))}
				</Panel>
			)}

			{discarding && (
				<DiscardDialog
					open={discardToken !== null}
					storeName={discarding.store}
					transactionDate={discarding.transactionDate}
					totalPaidCents={discarding.totalCents}
					currency={discarding.currency}
					itemCount={discarding.itemCount}
					createdAt={new Date(discarding.createdAt)}
					previewUrl={discarding.previewUrl}
					onCancel={() => setDiscardToken(null)}
					onKeepForLater={() => setDiscardToken(null)}
					onConfirm={handleConfirmDiscard}
					isSaving={isDiscarding}
				/>
			)}
		</div>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load your inbox"
			description="Your reviews are safe — only this page failed to load. Try again in a moment."
			to="/inbox"
			label="Reload inbox"
		/>
	);
}
