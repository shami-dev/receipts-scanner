import { lazy, type ReactNode, useEffect, useState } from "react";
import {
	data,
	type ShouldRevalidateFunctionArgs,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { SavedReceipt } from "~/components/receipts/saved-receipt";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { FlashToast } from "~/components/ui/flash-toast";
import { Toast } from "~/components/ui/toast";
import { useIsDemo } from "~/hooks/use-is-demo";
import { onlyHashChanges } from "~/lib/app-shell";
import {
	receiptThumbnailUrl,
	storedReceiptPreviewUrl,
} from "~/lib/cloudinary.server";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { demoPictureUrl } from "~/lib/demo-picture.server";
import { describeError } from "~/lib/describe-error";
import { fileTypeFromContentType } from "~/lib/file-type";
import { readFlash, redirectWithToast } from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";
import { describeCount } from "~/lib/format";
import { dropKeptDraft, savedDraftId } from "~/lib/kept-draft";
import { loadChunk } from "~/lib/load-chunk";
import { clearLoaderCache } from "~/lib/loader-cache";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { onlyFindChanges } from "~/lib/prices/find-link";
import { receiptContext } from "~/lib/receipt-context";
import { deleteReceipt } from "~/lib/receipt-removal.server";
import { isWritableReceiptEdit } from "~/lib/receipt-write-validation";
import {
	getInsightReceiptsForUser,
	getReceiptForUser,
	listAddedProductNames,
	listItemsElsewhere,
	type ReceiptDetail,
	updateReceiptForUser,
} from "~/lib/receipts.server";
import { listHref, readListRequest, receiptHref } from "~/lib/receipts-link";
import {
	checkTransactionYear,
	transactionYearMessage,
} from "~/lib/review-date-plausibility";
import { findSameItems } from "~/lib/same-item";
import { savedReceiptToExtraction } from "~/lib/saved-receipt-draft";
import { displayStoreName } from "~/lib/store-name";

import type { Route } from "./+types/receipts.$id";

// The editor is several times the size of the read-only view, and most visits
// only look. There is no `<Suspense>` around it on purpose: the view stays up,
// as during any other navigation, until the editor can be drawn, and the server
// waits for it before it answers.
const importEditor = () => import("~/components/receipts/receipt-editor");
const ReceiptEditor = lazy(async () => ({
	default: (await loadChunk(importEditor)).ReceiptEditor,
}));

const SAVE_FAILED = "Couldn't save your changes. The receipt is as it was.";

/** An answer that isn't another page: nothing was changed. */
function actionError(status: number, message?: string) {
	return data({ failed: { message: message ?? SAVE_FAILED } }, { status });
}

/** Deleted, or never there. */
function missingReceipt(params: URLSearchParams) {
	return redirectWithToast(listHref(params), {
		tone: "warning",
		picture: "missing",
		title: "Couldn't find that receipt",
		text: "You may have deleted it already.",
	});
}

/** The whole photo, and a small one for under the paper clip. */
function photoOf(receipt: ReceiptDetail) {
	const { sourcePublicId: publicId, sourceContentType } = receipt;
	const type = sourceContentType && fileTypeFromContentType(sourceContentType);
	if (publicId && type) {
		return {
			url: storedReceiptPreviewUrl(publicId, type),
			small: receiptThumbnailUrl(publicId, type),
		};
	}
	const url = demoPictureUrl(receipt);
	return url ? { url, small: url } : null;
}

export function meta({ loaderData }: Route.MetaArgs) {
	return [
		{
			title: loaderData
				? `${loaderData.storeName} · Receipts Scanner`
				: "Receipt · Receipts Scanner",
		},
	];
}

/** A sheet over the page is part of its address, and nothing to load for. */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs): boolean {
	return (
		!onlyHashChanges(args) &&
		!onlyFindChanges(args) &&
		args.defaultShouldRevalidate
	);
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const { searchParams } = new URL(request.url);
	// The demo can't save an edit, so a typed `?edit` shows the plain receipt.
	const isEditing = !isDemoUser(user) && searchParams.has("edit");

	// The editor needs the products the user has added, to offer beside the
	// product list, and the same items on the user's other receipts.
	const [receipt, receipts, addedProducts, elsewhere] = await Promise.all([
		getReceiptForUser(user.id, params.id),
		getInsightReceiptsForUser(user.id),
		isEditing ? listAddedProductNames(user.id) : {},
		isEditing ? listItemsElsewhere(user.id, params.id) : [],
	]);
	const around = receiptContext(
		receipts,
		params.id,
		readListRequest(searchParams),
	);
	if (!receipt || !around) return missingReceipt(searchParams);

	const flash = await readFlash(request);
	return data(
		{
			id: receipt.id,
			storeName: displayStoreName(receipt.storeName),
			extracted: savedReceiptToExtraction(receipt),
			photo: photoOf(receipt),
			around,
			isEditing,
			addedProducts,
			sameItems: findSameItems(
				receipt.items.map((item) => item.rawName),
				elsewhere,
			),
			toast: flash.toast,
		},
		{ headers: flash.headers },
	);
}

/**
 * Sent back to the list: the receipt was deleted on another device. The copy of
 * the list kept in this tab still has it, and would open it again by itself.
 */
export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
	try {
		return await serverLoader();
	} catch (answer) {
		if (answer instanceof Response) clearLoaderCache();
		throw answer;
	}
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
	if (request.method !== "POST") return actionError(405);

	const formData = await readFormData(request);
	const intent = formData.get("intent");

	if (intent === "delete") {
		try {
			const isDeleted = await deleteReceipt(user.id, params.id);
			if (!isDeleted) return missingReceipt(searchParams);
		} catch (error) {
			console.error(`Couldn't delete a receipt: ${describeError(error)}`);
			return actionError(500);
		}
		const next = formData.get("next");
		return redirectWithToast(
			typeof next === "string" && next !== ""
				? receiptHref(next, searchParams)
				: listHref(searchParams),
			{
				// A consequence, not a win: the quiet tone, like a discard.
				tone: "neutral",
				picture: "binned",
				title: "Receipt deleted",
				action: { label: "Undo", undo: { receipt: params.id } },
			},
		);
	}

	if (intent !== "update") return actionError(400);

	const payload = formData.get("payload");
	if (typeof payload !== "string") return actionError(400);

	let edited: ExtractedReceipt;
	try {
		edited = JSON.parse(payload) as ExtractedReceipt;
	} catch {
		return actionError(400);
	}
	if (!isWritableReceiptEdit(edited)) return actionError(400);

	// Named, unlike the failures above: the user is looking at the date field
	// and the photo, so correcting it is the whole fix.
	const yearCheck = checkTransactionYear(edited.receipt.transactionDate);
	if (!yearCheck.inRange) {
		return actionError(400, transactionYearMessage(yearCheck));
	}

	let updated: Awaited<ReturnType<typeof updateReceiptForUser>>;
	try {
		updated = await updateReceiptForUser(
			user.id,
			params.id,
			edited,
			readItemPositions(formData.get("changeElsewhere")),
		);
	} catch (error) {
		console.error(`Couldn't save an edit: ${describeError(error)}`);
		return actionError(500);
	}
	if (!updated) return missingReceipt(searchParams);

	return redirectWithToast(receiptHref(params.id, searchParams), {
		tone: "success",
		picture: "edited",
		title: "Changes saved",
		text:
			updated.otherReceipts > 0
				? `Also in ${describeCount(updated.otherReceipts, "other receipt")}.`
				: undefined,
	});
}

/**
 * A request that got no answer, say with the phone offline, is one to try again
 * and not a page that failed. The status keeps the router from loading the page
 * again, which would fail too. Doing either twice is safe.
 */
export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	try {
		return await serverAction();
	} catch (error) {
		if (request.signal.aborted || !(error instanceof Error)) throw error;
		return actionError(503, "Couldn't reach the server.");
	}
}

/** One form and one photo each: going to another receipt starts afresh. */
export default function ReceiptPage({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	return (
		<Receipt
			key={loaderData.id}
			loaderData={loaderData}
			actionData={actionData}
		/>
	);
}

function Receipt({
	loaderData,
	actionData,
}: Pick<Route.ComponentProps, "loaderData" | "actionData">) {
	const { id, storeName, extracted, photo, around, isEditing, toast } =
		loaderData;
	const isDemo = useIsDemo();
	const [params] = useSearchParams();
	const submit = useSubmit();
	const navigation = useNavigation();
	const viewHref = receiptHref(id, params);

	// The read-only view is where an edit ends, saved or left. A save that
	// changed nothing the database stores (a store name's capitals, say) would
	// otherwise look unsaved, and come back on the next edit.
	useEffect(() => {
		if (!isEditing) dropKeptDraft(savedDraftId(id));
	}, [isEditing, id]);

	// Fetched alongside the editor's data rather than after it.
	const isOpeningEditor =
		navigation.state === "loading" &&
		new URLSearchParams(navigation.location.search).has("edit");
	useEffect(() => {
		// Only a head start: a failure is dealt with when it's needed.
		if (isOpeningEditor) importEditor().catch(() => undefined);
	}, [isOpeningEditor]);

	if (isEditing) {
		return (
			<ReceiptEditor
				receiptId={id}
				extracted={extracted}
				storeName={storeName}
				previewUrl={photo?.url ?? null}
				addedProducts={loaderData.addedProducts}
				sameItems={loaderData.sameItems}
				viewHref={viewHref}
				serverError={actionData?.failed ?? null}
			/>
		);
	}

	const isDeleting =
		navigation.state !== "idle" &&
		navigation.formData?.get("intent") === "delete";
	const remove = () => {
		const form = new FormData();
		form.set("intent", "delete");
		// Beside the list, the next one down takes its place.
		const next = around.older ?? around.newer;
		if (next && matchMedia("(width >= 62.5rem)").matches) {
			form.set("next", next.id);
		}
		submit(form, { method: "post", action: viewHref });
	};
	return (
		<>
			<DeleteFailed
				failed={isDeleting ? undefined : actionData?.failed}
				onTryAgain={remove}
			>
				<FlashToast toast={toast} />
			</DeleteFailed>
			<SavedReceipt
				extracted={extracted}
				storeName={storeName}
				photo={photo}
				context={around}
				manage={
					isDemo
						? undefined
						: {
								editHref: receiptHref(id, params, { edit: true }),
								isDeleting,
								onDelete: remove,
							}
				}
			/>
		</>
	);
}

/** Once for each answer, and the next attempt clears it. */
function DeleteFailed({
	failed,
	onTryAgain,
	children,
}: {
	failed: object | undefined;
	onTryAgain: () => void;
	/** What shows when nothing failed. */
	children: ReactNode;
}) {
	const [dismissed, setDismissed] = useState<object | null>(null);
	if (!failed || failed === dismissed) return children;
	return (
		<Toast
			tone="error"
			picture="torn"
			title="Couldn't delete the receipt"
			text="Check your connection."
			action={{ label: "Try again", onClick: onTryAgain }}
			onDismiss={() => setDismissed(failed)}
		/>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<div className="desk p-6">
			<RouteErrorBoundary
				error={error}
				title="Couldn't load this receipt"
				description="Check your connection and try again."
				to="/receipts"
				label="Back to receipts"
				isPane
			/>
		</div>
	);
}
