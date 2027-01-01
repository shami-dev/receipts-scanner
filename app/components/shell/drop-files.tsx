import { useEffect, useState } from "react";
import { useAddFiles } from "~/hooks/use-add-files";
import { uploadQueue } from "~/lib/upload-queue";

/**
 * Files can be dropped on any page, and the whole window says so while they are
 * held over it. Not on one with a form being filled in (`isRefusing`): going to
 * Upload would leave it. There a drop does nothing, as the browser's own answer
 * is to open the file in the page's place.
 */
export function DropFiles({ isRefusing }: { isRefusing: boolean }) {
	const [isOver, setIsOver] = useState(false);
	const addFiles = useAddFiles();

	useEffect(() => {
		// A picture dragged from the page itself also counts as a file.
		let isOwn = false;
		const hasFiles = (event: DragEvent) =>
			!isOwn && (event.dataTransfer?.types.includes("Files") ?? false);

		function onOver(event: DragEvent) {
			if (!event.dataTransfer || !hasFiles(event)) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = isRefusing ? "none" : "copy";
			setIsOver(!isRefusing);
		}
		function onLeave(event: DragEvent) {
			// Out of the window, and not just from one element to the next.
			if (event.relatedTarget === null) setIsOver(false);
		}
		function onDrop(event: DragEvent) {
			setIsOver(false);
			if (!hasFiles(event)) return;
			event.preventDefault();
			if (isRefusing) return;
			uploadQueue.replaceWithNext(null);
			addFiles(Array.from(event.dataTransfer?.files ?? []));
		}
		const onStart = () => {
			isOwn = true;
		};
		const onEnd = () => {
			isOwn = false;
		};
		window.addEventListener("dragstart", onStart);
		window.addEventListener("dragend", onEnd);
		window.addEventListener("dragover", onOver);
		window.addEventListener("dragleave", onLeave);
		window.addEventListener("drop", onDrop);
		return () => {
			window.removeEventListener("dragstart", onStart);
			window.removeEventListener("dragend", onEnd);
			window.removeEventListener("dragover", onOver);
			window.removeEventListener("dragleave", onLeave);
			window.removeEventListener("drop", onDrop);
		};
	}, [addFiles, isRefusing]);

	if (!isOver) return null;
	return (
		<div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-(--dim) p-3">
			<p className="grid size-full place-items-center rounded-2xl border-4 border-primary border-dashed font-semibold text-2xl text-white">
				Drop your receipts here
			</p>
		</div>
	);
}
