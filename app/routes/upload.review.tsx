import { useEffect, useState } from "react";
import { data, Link, redirect, useNavigation, useSubmit } from "react-router";
import { ReceiptHeaderFields } from "~/components/receipt-header-fields";
import { ReceiptItemRow } from "~/components/receipt-item-row";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { PDF_CONTENT_TYPE } from "~/lib/file-type";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	deletePendingReceipt,
	getPendingReceipt,
} from "~/lib/pending-receipt.server";
import { toExtractedReceipt, validateDraft } from "~/lib/receipt-draft";
import { persistExtractedReceipts } from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/upload.review";

const ERROR_MESSAGE =
	"Something went wrong. Nothing was saved. Please try again.";

/** The action's only non-redirect outcome, typed once so callers need no cast. */
function actionError(status: number) {
	return data({ error: ERROR_MESSAGE }, { status });
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const token = url.searchParams.get("token");
	if (!token) {
		return redirect("/upload?expired=1");
	}

	const pending = await getPendingReceipt(token, user.id);
	if (!pending) {
		return redirect("/upload?expired=1");
	}

	return {
		token,
		filename: pending.filename,
		extracted: pending.extracted,
		/** Unix timestamp (ms) when the review session expires. */
		expiresAt: pending.expiresAt.getTime(),
	};
}

export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);

	if (request.method !== "POST") {
		return actionError(405);
	}

	const formData = await request.formData();
	const token = formData.get("token");
	const payloadStr = formData.get("payload");

	if (typeof token !== "string" || typeof payloadStr !== "string") {
		return actionError(400);
	}

	const pending = await getPendingReceipt(token, user.id);
	if (!pending) {
		return redirect("/upload?expired=1");
	}

	let edited: ExtractedReceipt;
	try {
		edited = JSON.parse(payloadStr) as ExtractedReceipt;
	} catch {
		return actionError(400);
	}

	if (
		!edited?.store?.name?.trim() ||
		!Array.isArray(edited?.receipt?.items) ||
		edited.receipt.items.length === 0
	) {
		return actionError(400);
	}

	const userId = user.id;

	// The PDF is already in Cloudinary — it was stored, and checked against the
	// user's existing receipts, before this review page was ever rendered. All
	// that is left is to persist the edited extraction alongside a pointer back
	// to that stored file.
	try {
		await persistExtractedReceipts(
			[
				{
					data: edited,
					source: {
						publicId: pending.cloudinaryPublicId,
						filename: pending.filename,
						contentType: PDF_CONTENT_TYPE,
					},
				},
			],
			userId,
		);
	} catch {
		return actionError(500);
	}

	// Ends the review only: the stored PDF stays, and is what makes a later
	// upload of the same file a duplicate.
	await deletePendingReceipt(token, userId);
	return redirect("/dashboard");
}

function formatTimeRemaining(expiresAt: number): string {
	const remaining = Math.max(0, expiresAt - Date.now());
	const totalMinutes = Math.ceil(remaining / 60_000);
	if (totalMinutes <= 0) return "less than a minute";
	if (totalMinutes === 1) return "1 minute";
	return `${totalMinutes} minutes`;
}

export default function UploadReview({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { token, filename, extracted, expiresAt } = loaderData;
	const { draft, actions, draggedIndex, dragOverIndex, dragHandlers } =
		useReceiptDraft(extracted);
	const [clientError, setClientError] = useState<string | null>(null);
	const [timeRemaining, setTimeRemaining] = useState(() =>
		formatTimeRemaining(expiresAt),
	);
	const navigation = useNavigation();
	const submit = useSubmit();

	useEffect(() => {
		const update = () => setTimeRemaining(formatTimeRemaining(expiresAt));
		update();
		const interval = setInterval(update, 60_000); // Update every minute
		return () => clearInterval(interval);
	}, [expiresAt]);

	const isSaving = navigation.state === "submitting";
	const errorMessage = clientError ?? actionData?.error;

	function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const problem = validateDraft(draft);
		setClientError(problem);
		if (problem) return;

		const fd = new FormData();
		fd.set("token", token);
		fd.set("payload", JSON.stringify(toExtractedReceipt(draft)));
		submit(fd, { method: "post" });
	}

	return (
		<main className="container mx-auto max-w-4xl">
			<h1 className="text-2xl font-bold mb-4">Review receipt</h1>
			<p className="mb-6 text-base-content/70">
				Receipt: <strong>{filename}</strong>
			</p>

			<div className="alert alert-info mb-6">
				<span>
					You have <strong>{timeRemaining}</strong> to complete your review.
					Save your receipt before the session expires.
				</span>
			</div>

			<form onSubmit={handleSubmit} className="space-y-8">
				{errorMessage && (
					<div className="alert alert-error">
						<span>{errorMessage}</span>
					</div>
				)}

				<ReceiptHeaderFields
					store={draft.store}
					transactionDate={draft.transactionDate}
					currency={draft.currency}
					totalPaidInput={draft.totalPaidInput}
					onStoreChange={actions.setStoreField}
					onTransactionDateChange={actions.setTransactionDate}
					onTotalPaidChange={actions.setTotalPaidInput}
					onTotalPaidBlur={actions.commitTotalPaidInput}
				/>

				<section className="card bg-base-200 shadow">
					<div className="card-body">
						<div className="flex items-center justify-between mb-4">
							<h2 className="card-title text-lg">Items</h2>
							<button
								id="add-item"
								type="button"
								className="btn btn-sm btn-outline"
								onClick={actions.addItem}
							>
								Add item
							</button>
						</div>
						<div className="overflow-x-auto md:overflow-x-visible">
							<table className="table table-zebra w-full">
								<thead>
									<tr>
										<th className="w-8" aria-label="Drag handle" />
										<th>Product / raw name</th>
										<th>Category</th>
										<th>Subcategory</th>
										<th>Product type</th>
										<th>Qty</th>
										<th>Unit (€)</th>
										<th>Total (€)</th>
										<th aria-label="Remove" />
									</tr>
								</thead>
								<tbody>
									{draft.items.map((entry, index) => (
										<ReceiptItemRow
											key={entry.id}
											entry={entry}
											index={index}
											isDragging={draggedIndex === index}
											isDropTarget={dragOverIndex === index}
											canRemove={draft.items.length > 1}
											onFieldChange={actions.setItemField}
											onPriceChange={actions.setItemPriceInput}
											onPriceBlur={actions.commitItemPriceInput}
											onRemove={actions.removeItem}
											drag={dragHandlers}
										/>
									))}
								</tbody>
							</table>
						</div>
					</div>
				</section>

				<div className="flex flex-wrap gap-4">
					<button
						id="save-receipt"
						type="submit"
						className="btn btn-primary"
						disabled={isSaving}
					>
						{isSaving ? (
							<>
								<span className="loading loading-spinner loading-sm" />
								<span>Saving...</span>
							</>
						) : (
							"Save receipt"
						)}
					</button>
					<Link
						to="/upload"
						className="btn btn-ghost"
						aria-disabled={isSaving}
						onClick={(e) => isSaving && e.preventDefault()}
					>
						Back to upload
					</Link>
				</div>
			</form>
		</main>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load this review"
			description="Nothing was saved. Upload the receipt again to start a new review."
			to="/upload"
			label="Back to upload"
		/>
	);
}
