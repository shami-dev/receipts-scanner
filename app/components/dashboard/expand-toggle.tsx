import { CaretDownIcon } from "~/components/icons";

interface ExpandToggleProps {
	expanded: boolean;
	onToggle: () => void;
	/** Label while collapsed — "Show all 11 subcategories". */
	collapsedLabel: string;
	/** Label while expanded; defaults to "Show fewer". */
	expandedLabel?: string;
}

/**
 * The footer row of a capped dashboard list: a full-bleed, left-aligned
 * "show more / show fewer" toggle under a hairline, matching the list's own
 * rows. The caret turns over rather than swapping, so the toggle reads as one
 * thing in both directions.
 */
export function ExpandToggle({
	expanded,
	onToggle,
	collapsedLabel,
	expandedLabel = "Show fewer",
}: ExpandToggleProps) {
	return (
		<button
			type="button"
			aria-expanded={expanded}
			data-link-host
			onClick={onToggle}
			className="focus-ring-inset flex w-full cursor-pointer items-center justify-start gap-2 border-hairline border-t px-4 py-3 font-medium text-sm transition-colors hover:bg-wash"
		>
			<span className="text-link">
				{expanded ? expandedLabel : collapsedLabel}
			</span>
			<CaretDownIcon
				aria-hidden="true"
				className={`h-4 w-4 text-base-content/70 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
			/>
		</button>
	);
}
