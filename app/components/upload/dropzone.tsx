import type { ChangeEvent, DragEvent, ReactNode, Ref } from "react";
import { ReceiptIcon } from "~/components/icons";

/**
 * The file picker. `hero` is the loudest thing on the landing screen, and only
 * there; `compact` is the dashed "drop more" strip for every state that has
 * something of its own above or below it (`/upload`'s `dropzoneVariant`).
 *
 * `isDragging` is a prop, not internal state, so a gallery can render both
 * halves of the drag interaction. All behaviour is callbacks out.
 */
interface DropzoneProps {
	variant?: "hero" | "compact";
	isDragging?: boolean;
	/** Comma-separated MIME list for the `<input accept>`. */
	accept?: string;
	maxFiles?: number;
	inputId?: string;
	inputRef?: Ref<HTMLInputElement>;
	onFilesSelected?: (e: ChangeEvent<HTMLInputElement>) => void;
	onDragOver?: (e: DragEvent<HTMLLabelElement>) => void;
	onDragLeave?: (e: DragEvent<HTMLLabelElement>) => void;
	onDrop?: (e: DragEvent<HTMLLabelElement>) => void;
	/** Overrides the default icon in the hero variant. */
	icon?: ReactNode;
}

const FORMATS = "JPG · PNG · HEIC · PDF";

export function Dropzone({
	variant = "hero",
	isDragging,
	accept,
	maxFiles = 5,
	inputId = "receipt-files",
	inputRef,
	onFilesSelected,
	onDragOver,
	onDragLeave,
	onDrop,
	icon,
}: DropzoneProps) {
	const dragged = isDragging ? "border-primary bg-wash" : "border-hairline";

	const input = (
		<input
			id={inputId}
			ref={inputRef}
			type="file"
			// Blank, so the browser doesn't show its own "No file chosen" tooltip.
			title=""
			multiple
			accept={accept}
			className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
			onChange={onFilesSelected}
		/>
	);

	if (variant === "compact") {
		return (
			<label
				htmlFor={inputId}
				className={`relative block cursor-pointer rounded-box border border-dashed px-6 py-8 text-center ${dragged}`}
				onDragOver={onDragOver}
				onDragLeave={onDragLeave}
				onDrop={onDrop}
			>
				{input}
				<p className="text-sm text-base-content/80">Drop more receipts here</p>
				<p className="mt-1 font-mono text-xs text-base-content/80">
					{FORMATS} — up to {maxFiles} files
				</p>
				<p className="mt-1 text-xs text-base-content/70">
					One receipt per photo — scan each separately.
				</p>
			</label>
		);
	}

	return (
		<label
			htmlFor={inputId}
			className={`relative flex cursor-pointer flex-col items-center gap-4 rounded-box border-2 border-dashed bg-base-200/40 px-8 py-14 text-center ${dragged}`}
			onDragOver={onDragOver}
			onDragLeave={onDragLeave}
			onDrop={onDrop}
		>
			{input}
			<div className="pointer-events-none flex flex-col items-center gap-4">
				{icon ?? (
					<div className="flex h-12 w-12 items-center justify-center rounded-full bg-base-100 shadow-sm">
						<ReceiptIcon aria-hidden className="h-6 w-6 text-base-content/70" />
					</div>
				)}
				{/* No heading of its own: the only page this lands on is already
				 * titled "Upload receipts", and "Drop receipts here" above the
				 * button said the same thing a second time. */}
				<p className="text-sm text-base-content/80">
					Drag receipts in, or select them below
				</p>
				<span className="btn btn-primary btn-sm">Choose files</span>
				<div className="flex flex-col items-center gap-1">
					<p className="font-mono text-xs text-base-content/80">
						{FORMATS} — up to {maxFiles} files
					</p>
					<p className="text-xs text-base-content/70">
						One receipt per photo — scan each separately.
					</p>
				</div>
			</div>
		</label>
	);
}
