import type { FailedScan } from "~/lib/scan-log.server";
import type { ReviewTicket } from "~/lib/to-review-rows";

/** How many files `/resources/scan-progress` can be asked about at once. */
export const MAX_ASKED = 20;

/** What it answers with, each file by its hash. */
export interface ScanProgress {
	read: { hash: string; ticket: ReviewTicket }[];
	running: string[];
	failed: FailedScan[];
}
