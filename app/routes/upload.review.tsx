import { useState } from "react";
import { data, Link, redirect, useNavigation, useSubmit } from "react-router";
import { ReceiptHeaderFields } from "~/components/receipt-header-fields";
import { ReceiptItemCard } from "~/components/receipt-item-card";
import { ReceiptPreview } from "~/components/receipt-preview";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	deletePendingReceipt,
	getPendingReceipt,
	listPendingReceipts,
} from "~/lib/pending-receipt.server";
import { toExtractedReceipt, validateDraft } from "~/lib/receipt-draft";
import {
	listSubcategoryNamesByCategory,
	persistExtractedReceipts,
} from "~/lib/receipts.server";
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

	// A batch upload leaves several reviews open at once, so this one says
	// where in the queue it sits. Ordered by creation, which is the order the
	// files were selected in.
	const queue = await listPendingReceipts(user.id);
	const position = queue.findIndex((entry) => entry.id === token) + 1;

	// The subcategory select offers the canonical vocabulary plus everything
	// already stored, so a name accepted once is offered thereafter. Global
	// taxonomy table, no user scoping — see the query's own comment.
	const knownSubcategories = await listSubcategoryNamesByCategory();

	return {
		token,
		position,
		queueLength: queue.length,
		knownSubcategories,
		filename: pending.filename,
		contentType: pending.contentType,
		// The picture of the receipt, rendered beside the fields. Cloudinary
		// made it at upload time; `CLOUDINARY_CLOUD_NAME` is server-only, so a
		// component could not compose this URL even if it wanted to.
		previewUrl: pending.previewUrl,
		extracted: pending.extracted,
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
						contentType: pending.contentType,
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

	// Straight on to the next receipt of the batch, if there is one — read
	// after the delete, so the one just confirmed is already gone. Only the
	// last review of a batch ends at the dashboard.
	const [next] = await listPendingReceipts(userId);
	if (next) {
		return redirect(`/upload/review?token=${encodeURIComponent(next.id)}`);
	}
	return redirect("/dashboard");
}

export default function UploadReview({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const {
		token,
		position,
		queueLength,
		filename,
		previewUrl,
		extracted,
		knownSubcategories,
	} = loaderData;
	const { draft, actions, draggedIndex, dragOverIndex, dragHandlers } =
		useReceiptDraft(extracted);
	const [clientError, setClientError] = useState<string | null>(null);
	const navigation = useNavigation();
	const submit = useSubmit();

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
		<main className="container mx-auto max-w-6xl">
			<div className="mb-4 flex flex-wrap items-baseline gap-3">
				<h1 className="text-2xl font-bold">Review receipt</h1>
				{queueLength > 1 && position > 0 && (
					<span className="badge badge-neutral">
						Receipt {position} of {queueLength}
					</span>
				)}
			</div>
			<p className="mb-6 text-base-content/70">
				Receipt: <strong>{filename}</strong>
				{queueLength > 1 && <> — saving this one takes you to the next.</>}
			</p>

			<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
				{/* Sticky so the paper stays in view while the fields scroll past it. */}
				<div className="lg:sticky lg:top-4">
					<ReceiptPreview previewUrl={previewUrl} filename={filename} />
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
							<ul className="space-y-3">
								{draft.items.map((entry, index) => (
									<ReceiptItemCard
										key={entry.id}
										entry={entry}
										index={index}
										isDragging={draggedIndex === index}
										isDropTarget={dragOverIndex === index}
										draggedIndex={draggedIndex}
										canRemove={draft.items.length > 1}
										knownSubcategories={knownSubcategories}
										onFieldChange={actions.setItemField}
										onPriceChange={actions.setItemPriceInput}
										onPriceBlur={actions.commitItemPriceInput}
										onRemove={actions.removeItem}
										drag={dragHandlers}
									/>
								))}
							</ul>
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
			</div>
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
