import { useState } from "react";
import { data, Link, redirect, useNavigation, useSubmit } from "react-router";
import { DeleteReceiptDialog } from "~/components/receipts/delete-receipt-dialog";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { receiptPreviewUrl } from "~/lib/cloudinary.server";
import { fileTypeFromContentType } from "~/lib/file-type";
import { formatCurrency, formatDate } from "~/lib/format";
import { deleteReceiptForUser, getReceiptForUser } from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/receipts.$id";

export async function loader({ request, params }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const receipt = await getReceiptForUser(user.id, params.id);
	if (!receipt) {
		throw new Response("Not Found", { status: 404 });
	}

	const fileType =
		receipt.sourcePublicId && receipt.sourceContentType
			? fileTypeFromContentType(receipt.sourceContentType)
			: null;

	return {
		receipt,
		previewUrl:
			receipt.sourcePublicId && fileType
				? receiptPreviewUrl(receipt.sourcePublicId, fileType)
				: null,
	};
}

export async function action({ request, params }: Route.ActionArgs) {
	const user = await requireUser(request);

	if (request.method !== "POST") {
		return data(null, { status: 405 });
	}

	const formData = await request.formData();
	if (formData.get("intent") !== "delete") {
		return data(null, { status: 400 });
	}

	const deleted = await deleteReceiptForUser(user.id, params.id);
	if (!deleted) {
		throw new Response("Not Found", { status: 404 });
	}

	return redirect("/receipts?deleted=1");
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

export default function ReceiptDetail({ loaderData }: Route.ComponentProps) {
	const { receipt, previewUrl } = loaderData;
	const [deleteOpen, setDeleteOpen] = useState(false);
	const submit = useSubmit();
	const navigation = useNavigation();
	const isDeleting =
		navigation.state !== "idle" &&
		navigation.formData?.get("intent") === "delete";

	function handleConfirmDelete() {
		const fd = new FormData();
		fd.set("intent", "delete");
		submit(fd, { method: "post" });
	}

	return (
		<main className="mx-auto max-w-3xl">
			<Link
				to="/receipts"
				className="focus-ring text-base-content/70 text-sm hover:text-base-content"
			>
				← Receipts
			</Link>

			<div className="mt-2 mb-4 flex items-start justify-between gap-4">
				<div>
					<h1 className="font-semibold text-2xl tracking-tight">
						{receipt.storeName}
					</h1>
					<p className="text-base-content/70 text-sm">
						{formatReceiptDate(receipt.transactionDate)}
					</p>
				</div>
				<button
					type="button"
					className="btn btn-outline btn-error btn-sm"
					onClick={() => setDeleteOpen(true)}
				>
					Delete
				</button>
			</div>

			<div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
				{previewUrl ? (
					<img
						src={previewUrl}
						alt=""
						className="w-full rounded-box border border-hairline object-cover"
					/>
				) : (
					<div className="flex aspect-[3/4] w-full items-center justify-center rounded-box border border-dashed border-hairline text-base-content/50 text-sm">
						No photo
					</div>
				)}

				<div className="flex flex-col gap-4">
					<div className="grid grid-cols-3 gap-4 rounded-box border border-hairline px-5 py-4">
						<div>
							<p className="text-base-content/70 text-xs">Total paid</p>
							<p className="font-semibold">
								{formatCurrency(receipt.totalPaidCents, receipt.currency)}
							</p>
						</div>
						<div>
							<p className="text-base-content/70 text-xs">Date</p>
							<p className="font-semibold">
								{formatReceiptDate(receipt.transactionDate)}
							</p>
						</div>
						<div>
							<p className="text-base-content/70 text-xs">Items</p>
							<p className="font-semibold">{receipt.items.length}</p>
						</div>
					</div>

					<div className="rounded-box border border-hairline">
						<div className="border-hairline-soft border-b px-5 py-2 text-base-content/70 text-sm">
							Items ({receipt.items.length})
						</div>
						<ul className="divide-y divide-hairline-soft">
							{receipt.items.map((item) => (
								<li
									key={item.id}
									className="flex items-center gap-3 px-5 py-3 text-sm"
								>
									<div className="min-w-0 flex-1">
										<p className="truncate font-medium">{item.rawName}</p>
										<p className="text-base-content/70 text-xs">
											{item.subcategoryName}
										</p>
									</div>
									<span className="shrink-0 text-base-content/70">
										×{item.quantity}
									</span>
									<span className="shrink-0 w-20 text-right font-mono tabular-nums">
										{formatCurrency(item.totalPriceCents, receipt.currency)}
									</span>
								</li>
							))}
						</ul>
					</div>
				</div>
			</div>

			<DeleteReceiptDialog
				open={deleteOpen}
				storeName={receipt.storeName}
				transactionDate={receipt.transactionDate}
				totalPaidCents={receipt.totalPaidCents}
				currency={receipt.currency}
				itemCount={receipt.items.length}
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
