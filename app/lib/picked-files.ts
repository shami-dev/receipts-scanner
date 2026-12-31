/**
 * Files picked in the menu, on their way to `/upload`. The menu is on every
 * page and the upload page is not, so the menu leaves them here and goes there,
 * and the page takes them as soon as it can add files. In memory only: a file
 * can't travel in a URL, and a reload means picking again.
 */
let waiting: File[] = [];
const listeners = new Set<() => void>();

export function leavePickedFiles(files: readonly File[]): void {
	if (files.length === 0) return;
	waiting = [...waiting, ...files];
	for (const listener of listeners) listener();
}

/** The waiting files, which are then no longer waiting. */
export function takePickedFiles(): File[] {
	const taken = waiting;
	if (taken.length > 0) {
		waiting = [];
		for (const listener of listeners) listener();
	}
	return taken;
}

/** For `useSyncExternalStore`: how many wait, so the page knows to take them. */
export function countPickedFiles(): number {
	return waiting.length;
}

export function onPickedFiles(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
