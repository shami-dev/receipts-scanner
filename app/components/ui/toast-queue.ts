import type { ToastTone } from "~/components/ui/toast";

/**
 * Which toast shows. Only one does; the others wait behind it, and the next one
 * peeks out. A page's own message comes first, the newest before older ones,
 * and one that can wait (`patient`, the email notice) comes last.
 */
export type QueuedToast = { id: string; tone: ToastTone; patient: boolean };

let queue: readonly QueuedToast[] = [];
const listeners = new Set<() => void>();

function set(next: readonly QueuedToast[]): void {
	queue = next;
	for (const listener of listeners) listener();
}

/** The order they show in, `added` included. */
export function enqueue(
	waiting: readonly QueuedToast[],
	added: QueuedToast,
): QueuedToast[] {
	return added.patient ? [...waiting, added] : [added, ...waiting];
}

/** Adds a toast; the returned function takes it out again. */
export function joinToastQueue(toast: QueuedToast): () => void {
	set(enqueue(queue, toast));
	return () => set(queue.filter((waiting) => waiting !== toast));
}

export function subscribeToToasts(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function toastQueue(): readonly QueuedToast[] {
	return queue;
}

const NONE: readonly QueuedToast[] = [];

/** On the server nothing has joined yet. */
export function serverToastQueue(): readonly QueuedToast[] {
	return NONE;
}
