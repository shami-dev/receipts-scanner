import { Link } from "react-router";
import {
	itemRowId,
	SEARCH_MATCH,
	SearchMatchLabel,
	useScrollToSearchMatch,
} from "~/components/receipts/search-match";
import { ItemSummary } from "~/components/review/item-summary";
import { ReceiptSummary } from "~/components/review/receipt-summary";
import { ReviewPreview } from "~/components/review/review-preview";
import { TotalsSums } from "~/components/review/review-totals-footer";
import { Badge } from "~/components/ui/badge";
import { Panel } from "~/components/ui/panel";
import { formatCurrency } from "~/lib/format";
import { formatLinePrice, lineDiscountCents } from "~/lib/line-discount";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { purchaseDetails } from "~/lib/quantity-label";
import { createReceiptDraft } from "~/lib/receipt-draft";
import { CATEGORY_DISPLAY_NAMES } from "~/lib/receipt-taxonomy";
import { reconcileDraft, totalsStatus } from "~/lib/review-reconciliation";

interface ReceiptViewProps {
	extracted: ExtractedReceipt;
	storeName: string;
	previewUrl: string | null;
	filename: string | null;
	/** The items a search on `/receipts` found, by position. */
	matchedItems: number[];
	/** Edit and Delete. Omit where the receipt can't be changed (the demo). */
	manage?: { editHref: string; onDelete: () => void };
}

/**
 * `/receipts/:id` read-only. A visit is usually "is this the right one?", not
 * a fix, so the page shows no inputs — but it is drawn from the review
 * screen's own parts, so opening Edit changes the controls and nothing else:
 * the photo where `/to-review/receipt` puts it, the same receipt summary
 * panel, item lines that read like the review rows' collapsed summaries, and
 * the totals laid out like the bottom of a receipt. The reconciliation check
 * is re-run over the *saved* rows, so a bad save shows in the badges here
 * without opening the editor.
 */
export function ReceiptView({
	extracted,
	storeName,
	previewUrl,
	filename,
	matchedItems,
	manage,
}: ReceiptViewProps) {
	useScrollToSearchMatch();
	const { receipt, store } = extracted;
	const draft = createReceiptDraft(extracted);
	const reconciliation = reconcileDraft(draft);
	// A saved receipt always has a total, and a gap marked correct during
	// review isn't stored, so a saved gap shows as a gap.
	const totals = totalsStatus(reconciliation, {
		totalEntered: true,
		dismissed: false,
	});
	const money = (cents: number) => formatCurrency(cents, receipt.currency);

	return (
		<div className="mt-2 flex flex-col gap-6">
			<div className="flex flex-wrap items-center justify-between gap-4">
				{/* The store is named once, in the summary panel below, as on the
				    review page; the hidden part gives the page its own name. */}
				<h1 className="font-semibold text-2xl tracking-tight">
					Receipt<span className="sr-only"> from {storeName}</span>
				</h1>
				{manage && (
					<div className="flex items-center gap-2">
						{/* Quieter than Edit and set apart from it; it always confirms. */}
						<button
							type="button"
							className="btn btn-ghost btn-sm text-error"
							onClick={manage.onDelete}
						>
							Delete
						</button>
						<Link to={manage.editHref} className="btn btn-primary btn-sm">
							Edit
						</Link>
					</div>
				)}
			</div>

			<div className="grid items-start gap-7 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
				<div className="lg:sticky lg:top-20">
					<ReviewPreview
						previewUrl={previewUrl}
						filename={filename ?? "receipt"}
					/>
				</div>

				<div className="flex min-w-0 flex-col gap-6">
					<Panel>
						<div className="px-5 py-4">
							<ReceiptSummary
								storeName={storeName}
								address={store.address}
								transactionDate={receipt.transactionDate}
								dateStatus="ok"
								totalText={money(receipt.totalPaidCents)}
								totalsStatus={totals}
								currency={receipt.currency}
							/>
						</div>
					</Panel>

					<Panel
						title={`Items · ${receipt.items.length}`}
						divided
						footer={
							<div className="flex flex-col gap-4">
								<TotalsSums
									linesTotalCents={reconciliation.linesTotalCents}
									discountCents={reconciliation.discountCents}
									depositCents={reconciliation.depositCents}
									totalPaidCents={receipt.totalPaidCents}
									excludedCents={draft.excludedCents}
									currency={receipt.currency}
									status={totals}
								/>
								{/* Where the review footer has "It's correct": here the
								    fix is in the editor. */}
								{totals.kind === "gap" && manage && (
									<p className="border-t border-hairline pt-4 text-sm text-base-content/70">
										Items don't match the total.{" "}
										<Link
											to={manage.editHref}
											className="text-link focus-ring font-medium"
										>
											Edit to fix
										</Link>
									</p>
								)}
							</div>
						}
					>
						{receipt.items.map((item, index) => {
							const matched = matchedItems.includes(index);
							return (
								<li
									// Saved lines have no identity the page is given, and the
									// list is never reordered here.
									// biome-ignore lint/suspicious/noArrayIndexKey: static, read-only list
									key={index}
									data-search-match={matched || undefined}
									className={`flex flex-col gap-2 scroll-mt-4 px-5 py-4 ${matched ? SEARCH_MATCH : ""}`}
								>
									{matched && <SearchMatchLabel />}
									<ItemSummary
										title={item.productType.trim() || item.rawName.trim()}
										{...formatLinePrice(
											item.totalPriceCents,
											lineDiscountCents(item),
											receipt.currency,
										)}
										priceDetails={purchaseDetails(item, receipt.currency)}
										printedName={item.rawName.trim()}
										categoryPath={[
											CATEGORY_DISPLAY_NAMES[item.category],
											item.subcategory.trim(),
										]
											.filter(Boolean)
											.join(" → ")}
										badges={
											item.pantryRelevant === false ? (
												<Badge tone="info">Not food</Badge>
											) : undefined
										}
									/>
									{matched && manage && (
										<Link
											to={`${manage.editHref}#${itemRowId(index)}`}
											className="text-link focus-ring self-start text-sm"
										>
											Edit item
										</Link>
									)}
								</li>
							);
						})}
					</Panel>
				</div>
			</div>
		</div>
	);
}
