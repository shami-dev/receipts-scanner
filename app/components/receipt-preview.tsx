import { useState } from "react";

interface ReceiptPreviewProps {
	/** Cloudinary delivery URL of a screen-sized JPEG, or `null` if there is none. */
	previewUrl: string | null;
	filename: string;
}

/**
 * The uploaded receipt, shown beside the fields it was extracted into, so a
 * price can be checked against the paper without leaving the page.
 *
 * Two sizes rather than one, because a receipt is not a photograph: fitted to
 * the panel a tall thermal roll becomes a grey ribbon, so the zoomed state
 * drops every constraint and lets the preview take its own width inside a
 * scroll container. Its own width, never a fixed one — the upload transform
 * caps a preview at 1200 px but never upscales, so a small scan would only
 * blur if it were stretched to a number chosen here.
 *
 * The URL is built server-side and handed down — `CLOUDINARY_CLOUD_NAME` never
 * reaches the browser.
 */
export function ReceiptPreview({ previewUrl, filename }: ReceiptPreviewProps) {
	const [isZoomed, setIsZoomed] = useState(false);

	return (
		<section className="card bg-base-200 shadow">
			<div className="card-body gap-3 p-4">
				<div className="flex items-center justify-between gap-2">
					<h2 className="card-title text-lg">Receipt</h2>
					{previewUrl && (
						<button
							type="button"
							className="btn btn-xs btn-outline"
							aria-pressed={isZoomed}
							onClick={() => setIsZoomed((zoomed) => !zoomed)}
						>
							{isZoomed ? "Fit to panel" : "Zoom"}
						</button>
					)}
				</div>

				{/* Fitted, the image takes half a phone screen at most, so the fields
				    are never far below it — and the panel's full share of a wide
				    screen, where they sit beside it. */}
				{previewUrl ? (
					<div className="max-h-[45vh] min-h-40 overflow-auto rounded-lg bg-base-100 lg:max-h-[75vh]">
						<button
							type="button"
							className={`block ${isZoomed ? "w-max cursor-zoom-out" : "w-full cursor-zoom-in"}`}
							aria-label={isZoomed ? "Fit receipt to panel" : "Zoom receipt"}
							onClick={() => setIsZoomed((zoomed) => !zoomed)}
						>
							<img
								src={previewUrl}
								loading="eager"
								alt={`Scan of ${filename}`}
								className={
									isZoomed
										? "max-w-none"
										: "mx-auto max-h-[40vh] w-auto object-contain lg:max-h-[70vh]"
								}
							/>
						</button>
					</div>
				) : (
					<p className="text-sm text-base-content/60">
						No preview available for this file — the fields beside it are still
						the extraction of the receipt you uploaded.
					</p>
				)}
			</div>
		</section>
	);
}
