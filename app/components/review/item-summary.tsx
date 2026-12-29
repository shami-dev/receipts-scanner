import type { ReactNode } from "react";

interface ItemSummaryProps {
	/** The product, else the printed name, else a placeholder. */
	title: string;
	/** The line total as it should read, e.g. "€1.56", "Free" or "—". */
	priceText: string;
	/** A discounted line's amount off, e.g. "€0.40 off" (`formatLinePrice`). */
	discountText?: string;
	/** Small print under the price, a line each: "2 × 300 ml", "€8.00 per l". */
	priceDetails?: string[];
	/** Shown only when it differs from the title. */
	printedName?: string;
	/** "Category → Subcategory", or "" when neither is known yet. */
	categoryPath: string;
	/** A to-do line, e.g. "Needs a product and a price". */
	note?: string;
	badges?: ReactNode;
}

/**
 * One item at a glance, one idea per line — name and price, the printed name,
 * Category → Subcategory, then any note and badges — rather than "·"-joined
 * fragments that wrap mid-phrase on a phone. The review row's collapsed
 * summary and the read-only receipt page both draw it, so a line reads the
 * same before and after it was saved.
 *
 * Spans only, so it can sit inside the review row's toggle button.
 */
export function ItemSummary({
	title,
	priceText,
	discountText,
	priceDetails = [],
	printedName,
	categoryPath,
	note,
	badges,
}: ItemSummaryProps) {
	return (
		// Two columns, so a second line under the price never pushes the
		// printed name and category down out of step with the name.
		<span className="flex min-w-0 flex-1 items-start justify-between gap-3">
			<span className="flex min-w-0 flex-col gap-1">
				{/* `leading-6` matches the review row's 24px tone ring. */}
				<span className="break-words font-medium text-sm leading-6">
					{title}
				</span>
				{printedName && printedName !== title && (
					<span className="text-pretty break-words text-xs text-base-content/70">
						{printedName}
					</span>
				)}
				{categoryPath && (
					<span className="text-pretty break-words text-xs text-base-content/70">
						{categoryPath}
					</span>
				)}
				{note && (
					<span className="text-pretty break-words text-xs text-base-content/70">
						{note}
					</span>
				)}
				{badges && (
					<span className="flex flex-wrap items-center gap-2">{badges}</span>
				)}
			</span>
			<span className="flex shrink-0 flex-col items-end font-mono">
				<span className="font-medium text-sm leading-6">{priceText}</span>
				{discountText && (
					<span className="text-xs text-base-content/70">{discountText}</span>
				)}
				{priceDetails.map((detail) => (
					<span key={detail} className="text-xs text-base-content/70">
						{detail}
					</span>
				))}
			</span>
		</span>
	);
}
