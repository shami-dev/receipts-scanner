import type { ChangeEvent, DragEvent, ReactNode, Ref } from "react";
import { PlusIcon, ReceiptIcon } from "~/components/icons";

/**
 * The file picker. `hero` is the loudest thing on the landing screen, and only
 * there; `compact` is the dashed "add more" strip for every state that has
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
	/** Set while a batch uploads or scans, so nothing is added mid-flight. */
	disabled?: boolean;
	/**
	 * The list already holds `maxFiles`. Turns the picker off like `disabled`,
	 * but the strip stays readable, because it now says how to make room.
	 */
	isFull?: boolean;
}

const FORMATS = "JPG · PNG · HEIC · PDF";

/** The input is invisible, so its focus ring is drawn on the button instead. */
const FOCUS_RING =
	"group-has-focus-visible:outline-1 group-has-focus-visible:outline-base-content group-has-focus-visible:outline-offset-1";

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
	disabled,
	isFull,
}: DropzoneProps) {
	const isOff = disabled || isFull;
	const dragged =
		isDragging && !isOff ? "border-primary bg-wash" : "border-hairline";
	const pointer = isOff ? "cursor-not-allowed" : "cursor-pointer";
	const dimmed = disabled ? "opacity-50" : "";

	// A disabled input doesn't take a drop, and the browser's answer to a file
	// nobody took is to open it, which would leave the page and lose the list.
	const refuseDrag = (e: DragEvent<HTMLLabelElement>) => {
		e.preventDefault();
		e.dataTransfer.dropEffect = "none";
	};
	const dragHandlers = {
		onDragOver: isOff ? refuseDrag : onDragOver,
		onDragLeave,
		onDrop: isOff ? refuseDrag : onDrop,
	};

	const input = (
		<input
			id={inputId}
			ref={inputRef}
			type="file"
			// Blank, so the browser doesn't show its own "No file chosen" tooltip.
			title=""
			// Short, so a screen reader doesn't read the whole label's text —
			// formats and all — as the control's name.
			aria-label={variant === "compact" ? "Add more receipts" : "Choose files"}
			multiple
			accept={accept}
			disabled={isOff}
			className={`absolute inset-0 h-full w-full opacity-0 ${pointer}`}
			onChange={onFilesSelected}
		/>
	);

	if (variant === "compact") {
		// A visible button, not just "drop more" text: on a phone there is
		// nothing to drop, and a dashed strip alone didn't read as something
		// that could take more files once a selection sat under it.
		return (
			<label
				htmlFor={inputId}
				className={`group relative flex flex-col items-center gap-4 rounded-box border border-dashed px-6 py-6 text-center sm:flex-row sm:justify-between sm:text-left ${pointer} ${dimmed} ${dragged}`}
				{...dragHandlers}
			>
				{input}
				<div className="pointer-events-none text-pretty">
					<p className="text-sm font-medium">
						{isFull
							? `${maxFiles} of ${maxFiles} files added`
							: "Have more receipts?"}
					</p>
					<p className="mt-1 font-mono text-xs text-base-content/80">
						{FORMATS} — up to {maxFiles} files
					</p>
					<p className="mt-1 text-xs text-base-content/70">
						{isFull
							? "To add another, remove one first."
							: "One receipt per photo — scan each separately."}
					</p>
				</div>
				<span
					className={`btn btn-outline btn-sm pointer-events-none shrink-0 ${isFull ? "btn-disabled" : ""} ${FOCUS_RING}`}
				>
					<PlusIcon aria-hidden className="h-4 w-4" />
					Add more
				</span>
			</label>
		);
	}

	return (
		<label
			htmlFor={inputId}
			className={`group relative flex flex-col items-center gap-4 rounded-box border-2 border-dashed bg-base-200/40 px-8 py-14 text-center ${pointer} ${dimmed} ${dragged}`}
			{...dragHandlers}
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
				<span className={`btn btn-primary btn-sm ${FOCUS_RING}`}>
					Choose files
				</span>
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
