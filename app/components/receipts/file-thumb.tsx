/**
 * The little receipt picture on a row of `/receipts`: a thumbnail of the stored
 * photo, or a dashed empty box where there is none.
 */
export function FileThumb({ thumbnailUrl }: { thumbnailUrl: string | null }) {
	return thumbnailUrl ? (
		<div className="h-12 w-10 shrink-0 overflow-hidden rounded-field border border-hairline">
			<img src={thumbnailUrl} alt="" className="h-full w-full object-cover" />
		</div>
	) : (
		<div className="h-12 w-10 shrink-0 rounded-field border border-hairline border-dashed" />
	);
}
