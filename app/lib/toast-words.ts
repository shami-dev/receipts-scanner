/**
 * A one-string message as a toast prints it: the first sentence is the title,
 * without its full stop, and the rest stands under it. For messages written
 * elsewhere, such as what an action answers with; a toast's own words are
 * better given as `title` and `text`.
 */
export function toastWords(message: string): { title: string; text?: string } {
	const [, first = message, rest] =
		message.trim().match(/^(.+?[.?])\s+(\S.*)$/s) ?? [];
	const title = first.trim().replace(/\.$/, "");
	return rest ? { title, text: rest } : { title };
}
