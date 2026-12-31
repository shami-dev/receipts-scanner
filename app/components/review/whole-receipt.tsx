import { useLayoutEffect, useRef } from "react";
import { CrossLine } from "~/components/line-icons";
import { ReviewPreview } from "~/components/review/review-preview";

/**
 * The whole receipt over the page, to look something up on it: all of a phone's
 * screen, a tall window from 700px. Render it while it is open.
 */
export function WholeReceipt({
	previewUrl,
	storeName,
	note,
	onClose,
}: {
	previewUrl: string;
	storeName: string;
	/** The day and the total. */
	note: string;
	onClose: () => void;
}) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		dialog.showModal();
		return () => dialog.close();
	}, []);

	return (
		<dialog
			ref={dialogRef}
			className="modal modal-bottom wide:modal-middle"
			aria-labelledby="whole-receipt-title"
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
		>
			<div className="modal-box flex h-dvh max-h-none flex-col overflow-hidden rounded-none bg-(--table) p-0 text-base-content wide:h-[92dvh] wide:w-140 wide:max-w-140 wide:rounded-box">
				<header className="flex items-center gap-1 bg-card py-1 pr-1 pl-4">
					<div className="min-w-0 flex-1">
						<h2
							id="whole-receipt-title"
							className="truncate font-semibold text-ink text-lg leading-6"
						>
							{storeName}
						</h2>
						<p className="text-sm">{note}</p>
					</div>
					<button
						type="button"
						aria-label="Close"
						onClick={onClose}
						className="press-ink grid size-12 shrink-0 cursor-pointer place-items-center rounded-key text-ink"
					>
						<CrossLine className="size-5" />
					</button>
				</header>
				<div className="min-h-0 flex-1 pb-(--safe-bottom)">
					<ReviewPreview
						isViewer
						previewUrl={previewUrl}
						filename={`the receipt from ${storeName}`}
					/>
				</div>
			</div>
			<button
				type="button"
				className="modal-backdrop cursor-pointer"
				aria-label="Close"
				tabIndex={-1}
				onClick={onClose}
			/>
		</dialog>
	);
}
