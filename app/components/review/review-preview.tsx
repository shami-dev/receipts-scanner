import { useState } from "react";

interface ReviewPreviewProps {
	/** Cloudinary delivery URL of a screen-sized JPEG, or `null` if there is none. */
	previewUrl: string | null;
	filename: string;
}

const MIN_ZOOM = 100;
const MAX_ZOOM = 400;
const ZOOM_STEP = 50;

/**
 * The uploaded receipt, shown beside the fields it was extracted into, so a
 * price can be checked against the paper without leaving the page.
 *
 * The design replaces the old binary Zoom/Fit toggle with a `join` of − / 100% /
 * + / Open. At 100% the image fits the panel width; above it the image takes its
 * own width inside a scroll container, the same escape hatch the old component
 * used for a tall thermal roll. "Open" is the way out to the full file in a new
 * tab — the one thing a zoom slider cannot give you on a phone photo.
 *
 * The URL is built server-side and handed down — `CLOUDINARY_CLOUD_NAME` never
 * reaches the browser.
 */
export function ReviewPreview({ previewUrl, filename }: ReviewPreviewProps) {
	const [zoom, setZoom] = useState(MIN_ZOOM);
	const fitted = zoom === MIN_ZOOM;

	return (
		<div className="flex flex-col gap-3">
			{previewUrl ? (
				<div className="max-h-[45vh] min-h-40 overflow-auto rounded-box border border-base-300 bg-base-100 lg:max-h-[75vh]">
					<img
						src={previewUrl}
						loading="eager"
						alt={`Scan of ${filename}`}
						className={
							fitted
								? "mx-auto max-h-[45vh] w-full object-contain lg:max-h-[75vh]"
								: "max-w-none"
						}
						style={fitted ? undefined : { width: `${zoom}%` }}
					/>
				</div>
			) : (
				<div className="rounded-box border border-base-300 bg-base-200/50 px-4 py-6 text-sm text-base-content/60">
					No preview available for this file — the fields beside it are still
					the extraction of the receipt you uploaded.
				</div>
			)}

			<div className="flex items-center justify-between gap-3">
				<span className="min-w-0 truncate font-mono text-2xs text-base-content/55">
					{filename}
				</span>
				{previewUrl && (
					<div className="join">
						<button
							type="button"
							className="btn btn-xs join-item"
							aria-label="Zoom out"
							disabled={zoom <= MIN_ZOOM}
							onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}
						>
							−
						</button>
						<button
							type="button"
							className="btn btn-xs join-item"
							aria-label="Fit to panel"
							onClick={() => setZoom(MIN_ZOOM)}
						>
							{zoom}%
						</button>
						<button
							type="button"
							className="btn btn-xs join-item"
							aria-label="Zoom in"
							disabled={zoom >= MAX_ZOOM}
							onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}
						>
							+
						</button>
						<a
							className="btn btn-xs join-item"
							href={previewUrl}
							target="_blank"
							rel="noreferrer"
						>
							Open
						</a>
					</div>
				)}
			</div>

			<p className="text-xs text-base-content/60">
				The photo stays put while you scroll the form.
			</p>
		</div>
	);
}
