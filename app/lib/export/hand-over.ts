/**
 * Gives the person a file they asked for: the share sheet on an iPhone or iPad,
 * from where it goes to an AI app or into Files, and a download anywhere else.
 * Call it straight from the tap: a browser opens no share sheet later than that.
 *
 * False when they closed the share sheet again, or it was open already.
 */
export async function handOver(file: File): Promise<boolean> {
	if (isIPhoneOrIPad() && canShare(file)) {
		try {
			await navigator.share({ files: [file] });
			return true;
		} catch (error) {
			const name = error instanceof DOMException ? error.name : "";
			if (name === "AbortError" || name === "InvalidStateError") return false;
			// The browser wouldn't after all, so it is a download here too.
		}
	}
	download(file);
	return true;
}

/**
 * A touch screen, and not Chrome's engine, the only one with `userAgentData`.
 * Chrome on a computer passes for a phone while its phone preview is on, and
 * would open the computer's share menu. On Android it downloads well, and
 * doesn't share every kind of file.
 */
const isIPhoneOrIPad = (): boolean =>
	window.matchMedia("(pointer: coarse)").matches &&
	!("userAgentData" in navigator);

const canShare = (file: File): boolean =>
	typeof navigator.canShare === "function" &&
	navigator.canShare({ files: [file] });

/** Safari still reads the address a while after the click. */
const KEPT_MS = 60_000;

function download(file: File): void {
	const url = URL.createObjectURL(file);
	const link = document.createElement("a");
	link.href = url;
	link.download = file.name;
	document.body.append(link);
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), KEPT_MS);
}
