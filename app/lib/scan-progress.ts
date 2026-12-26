import { z } from "zod";

/** What `/resources/scan-progress` answers with. */
export const ScanProgressResponseSchema = z.object({
	/** The open review of each asked-about file that has one, by its token. */
	tokens: z.array(z.string()),
});
export type ScanProgressResponse = z.infer<typeof ScanProgressResponseSchema>;

/** A file handed to a scan, as far as counting it is concerned. */
export type ScanProgressFile = {
	hash: string;
	/** "Start over": the review that was open before this scan replaces it. */
	replacesToken?: string;
};

/**
 * How many of a running scan's files have been read so far.
 *
 * A file that is being read again still has its old review until the scan gets
 * round to dropping it, so that one is not this scan's work and is left out.
 */
export function countScanned(
	files: readonly ScanProgressFile[],
	tokens: readonly string[],
): number {
	const replaced = new Set(files.map((file) => file.replacesToken));
	return tokens.filter((token) => !replaced.has(token)).length;
}
