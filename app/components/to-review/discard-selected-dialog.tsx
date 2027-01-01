import { useId, useRef } from "react";
import { ModalDialog } from "~/components/ui/modal-dialog";

/** Asked only for several at once. One is discarded right away, with Undo. */
export function DiscardSelectedDialog({
	count,
	onCancel,
	onDiscard,
}: {
	/** How many are selected. */
	count: number;
	onCancel: () => void;
	onDiscard: () => void;
}) {
	const cancelRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();
	return (
		<ModalDialog
			open
			headingId={headingId}
			descriptionId={descriptionId}
			onCancel={onCancel}
			busy={false}
			initialFocusRef={cancelRef}
			bodyClassName="flex flex-col gap-2 px-6 pt-6 pb-5"
			footer={
				<>
					<button
						ref={cancelRef}
						type="button"
						className="btn btn-ghost h-12 rounded-key text-base"
						onClick={onCancel}
					>
						Cancel
					</button>
					<button
						type="button"
						className="btn h-12 rounded-key border-danger bg-danger font-semibold text-base text-white"
						onClick={onDiscard}
					>
						{`Discard ${count} receipts`}
					</button>
				</>
			}
		>
			<h2 id={headingId} className="font-semibold text-ink text-xl">
				{`Discard ${count} receipts?`}
			</h2>
			<p id={descriptionId}>Nothing from them is saved.</p>
		</ModalDialog>
	);
}
