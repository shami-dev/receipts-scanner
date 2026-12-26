import { lazy, useEffect, useId, useState } from "react";
import { data, Form, Link, useNavigation, useSearchParams } from "react-router";
import { DeleteReceiptDialog } from "~/components/receipts/delete-receipt-dialog";
import { ReceiptView } from "~/components/receipts/receipt-view";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { FlashToast } from "~/components/ui/flash-toast";
import { useIsDemo } from "~/hooks/use-is-demo";
import { storedReceiptPreviewUrl } from "~/lib/cloudinary.server";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { demoPictureUrl } from "~/lib/demo-picture.server";
import { fileTypeFromContentType } from "~/lib/file-type";
import { readFlash, redirectWithToast } from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";
import { describeCount } from "~/lib/format";
import { dropKeptDraft, savedDraftId } from "~/lib/kept-draft";
import { loadChunk } from "~/lib/load-chunk";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { isWritableReceiptEdit } from "~/lib/receipt-write-validation";
import {
	deleteReceiptForUser,
	getReceiptForUser,
	listItemsElsewhere,
	listProductTypeNamesBySubcategory,
	updateReceiptForUser,
} from "~/lib/receipts.server";
import { backToReceiptsHref, receiptHref } from "~/lib/receipts-link";
import { readReceiptsSearch, receiptsMatcher } from "~/lib/receipts-search";
import {
	checkTransactionYear,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import { findSameItems } from "~/lib/same-item";
import { savedReceiptToExtraction } from "~/lib/saved-receipt-draft";

import type { Route } from "./+types/receipts.$id";

// The editor is several times the size of the read-only view, and most visits
// only look. There is no `<Suspense>` around it on purpose: the view stays up,
// as during any other navigation, until the editor can be drawn, and the server
// waits for it before it answers.
const importEditor = () => import("~/components/receipts/receipt-edit-form");
const ReceiptEditForm = lazy(async () => ({
	default: (await loadChunk(importEditor)).ReceiptEditForm,
}));

const ERROR_MESSAGE =
	"Couldn't save your changes. The receipt is as it was. Try again.";

export function meta({ loaderData }: Route.MetaArgs) {
	return [
		{
			title: loaderData
				? `${loaderData.storeName} · Receipts Scanner`
				: "Receipt · Receipts Scanner",
		},
	];
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const demo = isDemoUser(user);
	// The demo can't save an edit, so a typed `?edit` shows the plain receipt.
	const { searchParams } = new URL(request.url);
	const editing = !demo && searchParams.has("edit");

	// Only the edit form needs the suggestion lists, which are global taxonomy
	// tables with no user scoping, and the user's other receipts, for the same
	// items on them — see the queries' own comments.
	// The flash is "Changes saved", from an edit's own save redirecting back
	// here.
	const [receipt, knownProductTypes, elsewhere, flash] = await Promise.all([
		getReceiptForUser(user.id, params.id),
		editing ? listProductTypeNamesBySubcategory() : null,
		editing ? listItemsElsewhere(user.id, params.id) : [],
		readFlash(request),
	]);
	if (!receipt) {
		throw new Response("Not Found", { status: 404 });
	}

	// Opened from a search on /receipts: which of the items it was for.
	const search = readReceiptsSearch(searchParams);
	const matches = search && receiptsMatcher(search);
	const matchedItems = receipt.items.flatMap((item, index) =>
		matches?.(receipt, item).item ? [index] : [],
	);

	const fileType =
		receipt.sourcePublicId && receipt.sourceContentType
			? fileTypeFromContentType(receipt.sourceContentType)
			: null;

	return data(
		{
			id: receipt.id,
			storeName: receipt.storeName,
			transactionDate: receipt.transactionDate,
			totalPaidCents: receipt.totalPaidCents,
			currency: receipt.currency,
			filename: receipt.sourceFilename,
			extracted: savedReceiptToExtraction(receipt),
			previewUrl:
				receipt.sourcePublicId && fileType
					? storedReceiptPreviewUrl(receipt.sourcePublicId, fileType)
					: demoPictureUrl(receipt),
			matchedItems,
			editing,
			knownProductTypes: knownProductTypes ?? {},
			sameItems: findSameItems(
				receipt.items.map((item) => item.rawName),
				elsewhere,
			),
			toast: flash.toast,
		},
		{ headers: flash.headers },
	);
}

/** The positions a form field lists as JSON. Anything else in it is left out. */
function readItemPositions(field: FormDataEntryValue | null): number[] {
	if (typeof field !== "string") return [];
	try {
		const positions: unknown = JSON.parse(field);
		return Array.isArray(positions)
			? positions.filter((position) => Number.isInteger(position))
			: [];
	} catch {
		return [];
	}
}

export async function action({ request, params, context }: Route.ActionArgs) {
	const user = context.get(userContext);
	const { searchParams } = new URL(request.url);

	if (request.method !== "POST") {
		return data({ error: ERROR_MESSAGE }, { status: 405 });
	}

	const formData = await readFormData(request);
	const intent = formData.get("intent");

	if (intent === "delete") {
		const deleted = await deleteReceiptForUser(user.id, params.id);
		if (!deleted) {
			throw new Response("Not Found", { status: 404 });
		}
		// A consequence, not a win — the quiet tone, like a discard.
		return redirectWithToast(backToReceiptsHref(searchParams), {
			tone: "neutral",
			message: "Receipt deleted",
		});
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
	if (!isWritableReceiptEdit(edited)) {
		return data({ error: ERROR_MESSAGE }, { status: 400 });
	}

	// Named, unlike the failures above: the user is looking at the date field
	// and the photo, so correcting it is the whole fix.
	const yearCheck = checkTransactionYear(edited.receipt.transactionDate);
	if (!yearCheck.inRange) {
		return data({ error: transactionYearMessage(yearCheck) }, { status: 400 });
	}

	let updated: Awaited<ReturnType<typeof updateReceiptForUser>>;
	try {
		updated = await updateReceiptForUser(
			user.id,
			params.id,
			edited,
			readItemPositions(formData.get("changeElsewhere")),
		);
	} catch {
		return data({ error: ERROR_MESSAGE }, { status: 500 });
	}
	if (!updated) {
		throw new Response("Not Found", { status: 404 });
	}

	return redirectWithToast(receiptHref(params.id, searchParams), {
		tone: "success",
		message:
			updated.otherReceipts > 0
				? `Changes saved here and in ${describeCount(updated.otherReceipts, "other receipt")}`
				: "Changes saved",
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
		matchedItems,
		editing,
		knownProductTypes,
		sameItems,
		toast,
	} = loaderData;
	const demo = useIsDemo();
	const [searchParams] = useSearchParams();
	const viewHref = receiptHref(id, searchParams);
	// The read-only view is where an edit ends, saved or left. A save that
	// changed nothing the database stores (a store name's capitals, say) would
	// otherwise look unsaved, and come back on the next edit.
	useEffect(() => {
		if (!editing) dropKeptDraft(savedDraftId(id));
	}, [editing, id]);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const deleteFormId = useId();
	const navigation = useNavigation();
	const isDeleting =
		navigation.state !== "idle" &&
		navigation.formData?.get("intent") === "delete";
	// Fetched alongside the editor's data rather than after it.
	const openingEditor =
		navigation.state === "loading" &&
		new URLSearchParams(navigation.location.search).has("edit");
	useEffect(() => {
		// Only a head start: a failure is dealt with when it's needed.
		if (openingEditor) importEditor().catch(() => undefined);
	}, [openingEditor]);

	return (
		<main className="container mx-auto max-w-6xl">
			{/* No `!editing` guard needed: the only flash here is "Changes saved",
			 * which the save redirect sets on the plain view URL. */}
			<FlashToast toast={toast} />

			{editing ? (
				<>
					<Link
						to={viewHref}
						className="focus-ring text-base-content/70 text-sm hover:text-base-content"
					>
						Back to {storeName}
					</Link>
					<h1 className="mt-2 font-semibold text-2xl tracking-tight">
						Edit receipt
					</h1>
					<ReceiptEditForm
						extracted={extracted}
						previewUrl={previewUrl}
						filename={filename}
						matchedItems={matchedItems}
						knownProductTypes={knownProductTypes}
						sameItems={sameItems}
						receiptId={id}
						viewHref={viewHref}
						serverError={
							actionData && "error" in actionData ? actionData.error : null
						}
					/>
				</>
			) : (
				<>
					<Link
						to={backToReceiptsHref(searchParams)}
						className="focus-ring text-base-content/70 text-sm hover:text-base-content"
					>
						Back to receipts
					</Link>
					<ReceiptView
						extracted={extracted}
						storeName={storeName}
						previewUrl={previewUrl}
						filename={filename}
						matchedItems={matchedItems}
						manage={
							demo
								? undefined
								: {
										editHref: receiptHref(id, searchParams, { edit: true }),
										onDelete: () => setDeleteOpen(true),
									}
						}
					/>
				</>
			)}

			{!demo && (
				<>
					{/* A plain navigation: the delete redirects to /receipts, so there's
			    nothing to come back to here. */}
					<Form id={deleteFormId} method="post" hidden>
						<input type="hidden" name="intent" value="delete" />
					</Form>
					<DeleteReceiptDialog
						open={deleteOpen}
						storeName={storeName}
						transactionDate={transactionDate}
						totalPaidCents={totalPaidCents}
						currency={currency}
						itemCount={extracted.receipt.items.length}
						onCancel={() => setDeleteOpen(false)}
						formId={deleteFormId}
						isDeleting={isDeleting}
					/>
				</>
			)}
		</main>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Couldn't load this receipt"
			description="It may have been deleted, or belong to a different account."
			to="/receipts"
			label="Back to receipts"
		/>
	);
}
