import type { CategoryId } from "~/lib/receipt-taxonomy";
import { openmojiUrl, subcategoryEmojiCode } from "~/lib/subcategory-emoji";

/**
 * The small decorative food glyph shown beside a subcategory or item name —
 * a vendored OpenMoji colour SVG (`public/openmoji/`, CC BY-SA 4.0, see
 * `NOTICE`).
 *
 * Decoration only: it renders with `alt=""` and is skipped by assistive tech,
 * because the row's text already names the thing. When neither the subcategory
 * nor its category has a mapped glyph the component renders nothing rather
 * than a placeholder box — a missing picture must not shift the row's layout.
 *
 * `decoding="async"` keeps a long list (the "By subcategory" panel can show
 * ~60 rows) off the critical path; the files are ~1–2 KB each so they load
 * eagerly without a lazy-load pop-in. A codepoint that somehow has no file
 * (the `subcategory-emoji.test.ts` existence check should prevent it) hides
 * itself on error rather than showing a broken-image marker.
 */

interface SubcategoryImageProps {
	/** The subcategory name — canonical or an off-vocabulary proposal. */
	subcategory: string | null | undefined;
	/** Falls back to this category's glyph when the subcategory has none. */
	categoryId?: CategoryId | null;
	/** Rendered box size in px. Default 20. */
	size?: number;
	className?: string;
}

export function SubcategoryImage({
	subcategory,
	categoryId,
	size = 20,
	className,
}: SubcategoryImageProps) {
	const code = subcategoryEmojiCode(subcategory, categoryId);
	if (!code) return null;

	return (
		<img
			src={openmojiUrl(code)}
			alt=""
			width={size}
			height={size}
			decoding="async"
			onError={(e) => {
				e.currentTarget.hidden = true;
			}}
			className={`inline-block shrink-0 select-none${
				className ? ` ${className}` : ""
			}`}
		/>
	);
}
