/** Where a waiting receipt is reviewed. */
export function reviewUrl(token: string): string {
	return `/to-review/receipt?token=${encodeURIComponent(token)}`;
}
