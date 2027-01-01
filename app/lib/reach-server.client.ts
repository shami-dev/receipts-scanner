/**
 * Resolves once the server has answered, and otherwise throws what any lost
 * request does.
 *
 * To ask before loading code. Some browsers remember a module that failed to
 * load for as long as the page is open, so trying on a lost connection would
 * leave it missing when the connection is back. `navigator.onLine` can't tell:
 * it is true on a signal too weak to use.
 */
export async function reachServer(): Promise<void> {
	await fetch("/favicon.svg", { method: "HEAD", cache: "no-store" });
}
