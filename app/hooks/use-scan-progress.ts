import { useEffect, useState } from "react";
import { loadUploadSchemas } from "~/lib/cloudinary-upload.client";
import { countScanned, type ScanProgressFile } from "~/lib/scan-progress";

/** A receipt takes about 20 seconds to read, so this keeps up without fuss. */
const POLL_MS = 3_000;

/**
 * How many of `files` the running scan has read so far, asked every
 * {@link POLL_MS}. Pass an empty list when there is nothing to follow, and the
 * same array for as long as the scan runs — a new one starts the count again.
 *
 * A plain `fetch` rather than a fetcher, because this is only a status: iOS
 * Safari drops requests when the user switches apps, and a failed fetcher load
 * would swap the page for its error screen in the middle of a scan that is
 * going fine. A check that fails just leaves the count where it was.
 */
export function useScanProgress(files: readonly ScanProgressFile[]): number {
	const [progress, setProgress] = useState({ files, scanned: 0 });

	useEffect(() => {
		if (files.length === 0) return;

		const controller = new AbortController();
		const query = new URLSearchParams(files.map(({ hash }) => ["hash", hash]));
		let asking = false;

		async function ask() {
			if (asking || document.visibilityState !== "visible") return;
			asking = true;
			try {
				const { ScanProgressResponseSchema } = await loadUploadSchemas();
				const response = await fetch(`/resources/scan-progress?${query}`, {
					signal: controller.signal,
				});
				const parsed = ScanProgressResponseSchema.safeParse(
					await response.json(),
				);
				if (!parsed.success || controller.signal.aborted) return;
				const scanned = countScanned(files, parsed.data.tokens);
				// Never backwards: a receipt reviewed in another tab meanwhile
				// has left To review, but it was still read.
				setProgress((last) => ({
					files,
					scanned:
						last.files === files ? Math.max(last.scanned, scanned) : scanned,
				}));
			} catch {
				// Dropped, offline or signed out. The scan itself reports those.
			} finally {
				asking = false;
			}
		}

		const timer = window.setInterval(() => void ask(), POLL_MS);
		return () => {
			window.clearInterval(timer);
			controller.abort();
		};
	}, [files]);

	// A count left over from an earlier scan says nothing about this one.
	return progress.files === files ? progress.scanned : 0;
}
