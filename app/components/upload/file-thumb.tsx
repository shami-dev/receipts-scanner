/**
 * The little receipt picture on every Flow A row, from four sources in order of
 * preference:
 *
 * 1. a Cloudinary-delivered thumbnail (the stored copy, when there is one),
 * 2. a local `URL.createObjectURL` for a JPEG or PNG still on the user's disk,
 * 3. a typed extension tile for HEIC and PDF, which will not decode in an
 *    `<img>`,
 * 4. a dashed empty box for a format we cannot read at all.
 */
type ThumbSize = "sm" | "md" | "lg" | "xl";

const SIZE: Record<ThumbSize, string> = {
	sm: "w-8 h-10",
	md: "w-10 h-12",
	lg: "w-11 h-14",
	xl: "w-14 h-18",
};

interface FileThumbProps {
	size?: ThumbSize;
	thumbnailUrl?: string | null;
	objectUrl?: string | null;
	/** Short extension label, e.g. "PDF" or "HEIC". */
	label?: string | null;
	/** Greyed to match an excluded or on-hold row. */
	dimmed?: boolean;
	/** Defer fetching the image until it nears the viewport — for long lists. */
	lazy?: boolean;
}

export function FileThumb({
	size = "md",
	thumbnailUrl,
	objectUrl,
	label,
	dimmed,
	lazy,
}: FileThumbProps) {
	const src = thumbnailUrl ?? objectUrl ?? null;
	const dim = dimmed ? "opacity-60" : "";

	if (src) {
		return (
			<div
				className={`${SIZE[size]} shrink-0 overflow-hidden rounded-field border border-hairline ${dim}`}
			>
				<img
					src={src}
					alt=""
					loading={lazy ? "lazy" : undefined}
					decoding={lazy ? "async" : undefined}
					className="h-full w-full object-cover"
				/>
			</div>
		);
	}

	if (label) {
		return (
			<div
				className={`${SIZE[size]} flex shrink-0 items-center justify-center rounded-field border border-hairline bg-wash ${dim}`}
			>
				<span className="text-2xs font-semibold text-base-content/80">
					{label}
				</span>
			</div>
		);
	}

	return (
		<div
			className={`${SIZE[size]} shrink-0 rounded-field border border-dashed border-hairline ${dim}`}
		/>
	);
}
