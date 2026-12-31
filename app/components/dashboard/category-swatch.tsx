import type { CSSProperties } from "react";
import type { CategoryBar } from "~/lib/category-breakdown";

/**
 * A category's paint: its `--cat-*` token. The uncategorised remainder, and an
 * id the taxonomy no longer knows, are hatched in grey instead — grey can't be
 * told from the teal and green end under simulated protanopia, and texture can.
 */
export function categoryFill({
	colorVar,
	hatched,
}: Pick<CategoryBar, "colorVar" | "hatched">): CSSProperties {
	return hatched
		? {
				background: `repeating-linear-gradient(45deg, color-mix(in oklch, var(${colorVar}) 30%, transparent) 0 2px, var(${colorVar}) 2px 4px)`,
			}
		: { background: `var(${colorVar})` };
}

/** The 12px square that ties a row to its category. Always beside the name. */
export function CategorySwatch({
	colorVar,
	hatched = false,
	faded = false,
}: {
	colorVar: string;
	hatched?: boolean;
	/** Another category is the one picked. */
	faded?: boolean;
}) {
	return (
		<span
			aria-hidden="true"
			className={`h-3 w-3 shrink-0 rounded-xs transition-opacity ${faded ? "opacity-40" : ""}`}
			style={categoryFill({ colorVar, hatched })}
		/>
	);
}
