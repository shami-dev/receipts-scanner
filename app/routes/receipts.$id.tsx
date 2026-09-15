import { useEffect, useState } from "react";
import {
	data,
	Link,
	redirect,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { DeleteReceiptDialog } from "~/components/receipts/delete-receipt-dialog";
import { ReceiptEditForm } from "~/components/receipts/receipt-edit-form";
import { ReceiptView } from "~/components/receipts/receipt-view";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Toast } from "~/components/ui/toast";
import { receiptPreviewUrl } from "~/lib/cloudinary.server";
import { fileTypeFromContentType } from "~/lib/file-type";
import { formatDate } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { isValidCategoryId } from "~/lib/receipt-taxonomy";
import {
	deleteReceiptForUser,
	getReceiptForUser,
	listProductTypeNamesBySubcategory,
	listSubcategoryNamesByCategory,
	updateReceiptForUser,
} from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";
import {
	checkTransactionYear,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import { savedReceiptToExtraction } from "~/lib/saved-receipt-draft";

import type { Route } from "./+types/receipts.$id";

const ERROR_MESSAGE =
	"Something went wrong. Nothing was changed. Please try again.";

export async function loader({ request, params }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const editing = new URL(request.url).searchParams.has("edit");

	// The edit form's suggestion lists are only worth fetching when it's open.
	// Global taxonomy tables, no user scoping — see the queries' own comments.
	const [receipt, knownSubcategories, knownProductTypes] = await Promise.all([
		getReceiptForUser(user.id, params.id),
		editing ? listSubcategoryNamesByCategory() : null,
		editing ? listProductTypeNamesBySubcategory() : null,
	]);
	if (!receipt) {
		throw new Response("Not Found", { status: 404 });
	}

	const fileType =
		receipt.sourcePublicId && receipt.sourceContentType
			? fileTypeFromContentType(receipt.sourceContentType)
			: null;

	return {
		id: receipt.id,
		storeName: receipt.storeName,
		transactionDate: receipt.transactionDate,
		totalPaidCents: receipt.totalPaidCents,
		currency: receipt.currency,
		filename: receipt.sourceFilename,
		extracted: savedReceiptToExtraction(receipt),
		previewUrl:
			receipt.sourcePublicId && fileType
				? receiptPreviewUrl(receipt.sourcePublicId, fileType)
				: null,
		editing,
		knownSubcategories: knownSubcategories ?? {},
		knownProductTypes: knownProductTypes ?? {},
	};
}

/**
 * Whether an edit payload is structurally something `updateReceiptForUser` can
 * write. The client ran `validateDraft` already; the action trusts none of it.
 * Money must arrive as integer cents and quantities as finite numbers — both
 * feed `toNetLine`'s arithmetic — and each line's category must be one of
 * the vocabulary's ids — `findOrCreateCategory` would otherwise mint a global
 * category row from whatever string was posted.
 */
function isWritableEdit(edited: ExtractedReceipt): boolean {
	return (
		typeof edited?.store?.name === "string" &&
		edited.store.name.trim() !== "" &&
		(edited.store.address === null ||
			typeof edited.store.address === "string") &&
		Number.isInteger(edited.receipt?.totalPaidCents) &&
		edited.receipt.totalPaidCents >= 0 &&
		Array.isArray(edited.receipt.items) &&
		edited.receipt.items.length > 0 &&
		!Number.isNaN(new Date(edited.receipt.transactionDate).getTime()) &&
		edited.receipt.items.every(
			(item) =>
				typeof item?.rawName === "string" &&
				typeof item.subcategory === "string" &&
				typeof item.productType === "string" &&
				isValidCategoryId(item.category) &&
				(item.quantity === null ||
					(Number.isFinite(item.quantity) && item.quantity >= 0)) &&
				(item.unitPriceCents === null ||
					Number.isInteger(item.unitPriceCents)) &&
				Number.isInteger(item.grossPriceCents) &&
				Number.isInteger(item.discountCents) &&
				Number.isInteger(item.totalPriceCents),
		)
	);
}

export async function action({ request, params }: Route.ActionArgs) {
	const user = await requireUser(request);

	if (request.method !== "POST") {
		return data({ error: ERROR_MESSAGE }, { status: 405 });
	}

	const formData = await request.formData();
	const intent = formData.get("intent");

	if (intent === "delete") {
		const deleted = await deleteReceiptForUser(user.id, params.id);
		if (!deleted) {
			throw new Response("Not Found", { status: 404 });
		}
		return redirect("/receipts?deleted=1");
	}

	if (intent !== "update") {
		return data({ error: ERROR_MESSAGE }, { status: 400 });
	}

	const payload = formData.get("payload");
	if (typeof payload !== "string") {
		return data({ error: ERROR_MESSAGE }, { status: 400 });
	}

	let edited: ExtractedReceipt;
	try {
		edited = JSON.parse(payload) as ExtractedReceipt;
	} catch {
		return data({ error: ERROR_MESSAGE }, { status: 400 });
	}
	if (!isWritableEdit(edited)) {
		return data({ error: ERROR_MESSAGE }, { status: 400 });
	}

	// Named, unlike the failures above: the user is looking at the date field
	// and the photo, so correcting it is the whole fix.
	const yearCheck = checkTransactionYear(edited.receipt.transactionDate);
	if (!yearCheck.inRange) {
		return data({ error: transactionYearMessage(yearCheck) }, { status: 400 });
	}

	let updated: boolean;
	try {
		updated = await updateReceiptForUser(user.id, params.id, edited);
	} catch {
		return data({ error: ERROR_MESSAGE }, { status: 500 });
	}
	if (!updated) {
		throw new Response("Not Found", { status: 404 });
	}

	return redirect(`/receipts/${encodeURIComponent(params.id)}?saved=1`);
}

/** "Sat 13 Sep 2026" — read as printed, matching every other receipt date. */
function formatReceiptDate(date: Date): string {
	return formatDate(date, "de-DE", {
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	});
}

export default function ReceiptDetail({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const {
		id,
		storeName,
		transactionDate,
		totalPaidCents,
		currency,
		filename,
		extracted,
		previewUrl,
		editing,
		knownSubcategories,
		knownProductTypes,
	} = loaderData;
	const viewHref = `/receipts/${encodeURIComponent(id)}`;
	const [deleteOpen, setDeleteOpen] = useState(false);
	const submit = useSubmit();
	const navigation = useNavigation();
	const isDeleting =
		navigation.state !== "idle" &&
		navigation.formData?.get("intent") === "delete";

	// The redirect after a saved edit lands here with `?saved=1`. Consumed into
	// state and stripped from the URL, so a refresh doesn't re-show the toast.
	// Keyed on the param rather than run once on mount like `/receipts`'
	// `?deleted=1`: saving redirects from `?edit` to this same route, which
	// re-renders the mounted component instead of mounting a new one.
	const [searchParams, setSearchParams] = useSearchParams();
	const [showSavedToast, setShowSavedToast] = useState(false);
	const savedParam = searchParams.get("saved");
	useEffect(() => {
		if (savedParam !== "1") return;
		setShowSavedToast(true);
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				next.delete("saved");
				return next;
			},
			{ replace: true },
		);
	}, [savedParam, setSearchParams]);

	function handleConfirmDelete() {
		const fd = new FormData();
		fd.set("intent", "delete");
		submit(fd, { method: "post" });
	}

	const dateLabel = formatReceiptDate(transactionDate);

	return (
		<main className="container mx-auto max-w-6xl">
			{showSavedToast && !editing && (
				<Toast tone="success" onDismiss={() => setShowSavedToast(false)}>
					Changes saved
				</Toast>
			)}

			{editing ? (
				<>
					<Link
						to={viewHref}
						className="focus-ring text-base-content/70 text-sm hover:text-base-content"
					>
						← {storeName}
					</Link>
					<h1 className="mt-2 font-semibold text-2xl tracking-tight">
						Edit receipt
					</h1>
					<ReceiptEditForm
						extracted={extracted}
						previewUrl={previewUrl}
						filename={filename}
						knownSubcategories={knownSubcategories}
						knownProductTypes={knownProductTypes}
						viewHref={viewHref}
						serverError={
							actionData && "error" in actionData ? actionData.error : null
						}
					/>
				</>
			) : (
				<>
					<Link
						to="/receipts"
						className="focus-ring text-base-content/70 text-sm hover:text-base-content"
					>
						← Receipts
					</Link>
					<ReceiptView
						extracted={extracted}
						storeName={storeName}
						dateLabel={dateLabel}
						previewUrl={previewUrl}
						filename={filename}
						editHref={`${viewHref}?edit`}
						onDelete={() => setDeleteOpen(true)}
					/>
				</>
			)}

			<DeleteReceiptDialog
				open={deleteOpen}
				storeName={storeName}
				transactionDate={transactionDate}
				totalPaidCents={totalPaidCents}
				currency={currency}
				itemCount={extracted.receipt.items.length}
				onCancel={() => setDeleteOpen(false)}
				onConfirm={handleConfirmDelete}
				isDeleting={isDeleting}
			/>
		</main>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load this receipt"
			description="It may have been deleted, or belong to a different account."
			to="/receipts"
			label="Back to receipts"
		/>
	);
}
