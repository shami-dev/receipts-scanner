import { CaretDownIcon } from "~/components/icons";

interface ExpandToggleProps {
	expanded: boolean;
	onToggle: () => void;
	/** Label while collapsed — "Show all 11 subcategories". */
	collapsedLabel: string;
}

/**
 * The footer row of a capped list in a `PanelCard`: a full-bleed, left-aligned
 * "show more / show fewer" toggle under a hairline, matching the list's own
 * rows. A list with no box around it uses `ListToggle` instead. The caret turns over rather than swapping, so the toggle reads as one
 * thing in both directions.
 */
export function ExpandToggle({
	expanded,
	onToggle,
	collapsedLabel,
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
				{expanded ? "Show fewer" : collapsedLabel}
			</span>
			<CaretDownIcon
				aria-hidden="true"
				className={`h-4 w-4 text-base-content/70 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
			/>
		</button>
	);
}
