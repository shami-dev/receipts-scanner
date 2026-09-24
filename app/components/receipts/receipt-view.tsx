import { Link } from "react-router";
import { CheckIcon, WarningIcon } from "~/components/icons";
import { ReviewPreview } from "~/components/review/review-preview";
import { SubcategoryImage } from "~/components/subcategory-image";
import { Badge } from "~/components/ui/badge";
import { Banner } from "~/components/ui/banner";
import { formatCurrency } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { createReceiptDraft } from "~/lib/receipt-draft";
import { reconcileDraft } from "~/lib/review-reconciliation";

interface ReceiptViewProps {
	extracted: ExtractedReceipt;
	storeName: string;
	/** Pre-formatted, e.g. "Sa., 13. Sept. 2026". */
	dateLabel: string;
	previewUrl: string | null;
	filename: string | null;
	editHref: string;
	onDelete: () => void;
}

/** "×2" for a counted line, "1.42 kg" for a weighed one. */
function quantityLabel(quantity: number | null, unit: string): string {
	const q = quantity ?? 1;
	return unit === "kg" ? `${q} kg` : `×${q}`;
}

/**
 * `/receipts/:id` read-only (sketch 2a). A visit is usually "is this the right
 * one?", not a fix, so the page opens on the numbers rather than on inputs —
 * with the photo in the same place `/to-review/receipt` puts it, and the
 * reconciliation check re-run over the *saved* rows, so a bad save is visible
 * here without opening the editor.
 */
export function ReceiptView({
	extracted,
	storeName,
	dateLabel,
	previewUrl,
	filename,
	editHref,
	onDelete,
}: ReceiptViewProps) {
	const { receipt, store } = extracted;
	const reconciliation = reconcileDraft(createReceiptDraft(extracted));
	const gap = formatCurrency(
		Math.abs(reconciliation.gapCents),
		receipt.currency,
	);

	return (
		<>
			<div className="mt-2 mb-6 flex flex-wrap items-start justify-between gap-4">
				<div className="min-w-0">
					<h1 className="font-semibold text-2xl tracking-tight">{storeName}</h1>
					<p className="text-base-content/70 text-sm">
						{dateLabel}
						{store.address ? ` · ${store.address}` : ""}
					</p>
				</div>
				<div className="flex items-center gap-2">
					{/* Quieter than Edit and set apart from it; it always confirms. */}
					<button
						type="button"
						className="btn btn-ghost btn-sm text-error"
						onClick={onDelete}
					>
						Delete
					</button>
					<Link to={editHref} className="btn btn-primary btn-sm">
						Edit
					</Link>
				</div>
			</div>

			<div className="grid items-start gap-7 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
				<div className="lg:sticky lg:top-4">
					<ReviewPreview
						previewUrl={previewUrl}
						filename={filename ?? "receipt"}
					/>
				</div>

				<div className="flex min-w-0 flex-col gap-4">
					<dl className="grid grid-cols-2 gap-4 rounded-box border border-hairline px-5 py-4 sm:grid-cols-4">
						<div>
							<dt className="text-base-content/70 text-xs">Total paid</dt>
							<dd className="font-mono font-semibold text-2xl tabular-nums">
								{formatCurrency(receipt.totalPaidCents, receipt.currency)}
							</dd>
						</div>
						<div>
							<dt className="text-base-content/70 text-xs">Date</dt>
							<dd className="font-medium">{dateLabel}</dd>
						</div>
						<div className="min-w-0">
							<dt className="text-base-content/70 text-xs">Store</dt>
							<dd className="truncate font-medium">{storeName}</dd>
						</div>
						<div>
							<dt className="text-base-content/70 text-xs">Items</dt>
							<dd className="font-medium">{receipt.items.length}</dd>
						</div>
					</dl>

					{reconciliation.matches ? (
						<Banner
							tone="success"
							icon={<CheckIcon aria-hidden className="h-5 w-5" />}
							title="Lines add up to the total"
						/>
					) : (
						<Banner
							tone="warning"
							icon={<WarningIcon aria-hidden className="h-5 w-5" />}
							title={`Lines add up to ${formatCurrency(reconciliation.linesTotalCents, receipt.currency)} — ${gap} ${reconciliation.gapCents > 0 ? "short of" : "over"} the total paid.`}
							actions={
								<Link to={editHref} className="text-link focus-ring text-sm">
									Edit to fix
								</Link>
							}
						/>
					)}

					<div className="rounded-box border border-hairline">
						<div className="border-hairline-soft border-b px-5 py-2 text-base-content/70 text-sm">
							Items ({receipt.items.length})
						</div>
						<ul className="divide-y divide-hairline-soft">
							{receipt.items.map((item, index) => (
								<li
									// Saved lines have no identity the page is given, and the
									// list is never reordered here.
									// biome-ignore lint/suspicious/noArrayIndexKey: static, read-only list
									key={index}
									// Phone: name over badge, with qty and price beside both.
									// Wider: one row of four columns, so the badges line up.
									className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-1 px-5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_4rem_5rem]"
								>
									<p
										className={`min-w-0 truncate font-medium ${
											item.pantryRelevant === false
												? "text-base-content/70"
												: ""
										}`}
									>
										{item.rawName}
										{item.pantryRelevant === false && (
											<span className="ml-2 align-middle">
												<Badge tone="info">Not food</Badge>
											</span>
										)}
									</p>
									<Badge
										tone="neutral"
										className="col-start-1 row-start-2 min-w-0 max-w-full justify-self-start sm:col-start-2 sm:row-start-1"
									>
										<SubcategoryImage
											subcategory={item.subcategory}
											categoryId={item.category}
											size={16}
										/>
										<span className="truncate">{item.subcategory}</span>
									</Badge>
									<span className="row-span-2 text-right text-base-content/70 tabular-nums sm:row-span-1">
										{quantityLabel(item.quantity, item.unit)}
									</span>
									<span className="row-span-2 text-right font-mono tabular-nums sm:row-span-1">
										{formatCurrency(item.totalPriceCents, receipt.currency)}
									</span>
								</li>
							))}
						</ul>
					</div>

					{filename && (
						<p className="text-base-content/70 text-xs">
							Scanned from {filename}
						</p>
					)}
				</div>
			</div>
		</>
	);
}
