import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { BackLine, CrossLine } from "~/components/line-icons";

const ICON_BUTTON =
	"press-ink grid size-11 shrink-0 place-items-center rounded-key text-ink";

/**
 * A list over the page: up from the bottom edge on a phone, in the middle from
 * 700px. Render it while it is open; closing is taking it away.
 *
 * `view` names what is in it. When that changes the list starts at its top
 * again and the focus goes to the new heading.
 */
export function BottomSheet({
	view,
	title,
	note,
	picture,
	onClose,
	onBack,
	children,
}: {
	view: string;
	title: string;
	note?: string;
	/** Of what the sheet is about, before its heading. */
	picture?: ReactNode;
	onClose: () => void;
	onBack?: () => void;
	children: ReactNode;
}) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const listRef = useRef<HTMLDivElement>(null);

	// A layout effect, since its cleanup still finds the dialog on the page.
	useLayoutEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		dialog.showModal();
		// Closing also gives the focus back to what opened it.
		return () => dialog.close();
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the view changes
	useEffect(() => {
		headingRef.current?.focus({ preventScroll: true });
		listRef.current?.scrollTo(0, 0);
	}, [view]);

	return (
		<dialog
			ref={dialogRef}
			className="modal modal-bottom wide:modal-middle"
			aria-labelledby="sheet-title"
			onCancel={(event) => {
				// Escape, or back on Android: one step, like the button.
				event.preventDefault();
				(onBack ?? onClose)();
			}}
		>
			<div className="modal-box flex max-h-[min(82dvh,40rem)] flex-col overflow-hidden bg-card p-0 text-base-content wide:w-110">
				<header className="flex items-start gap-1 border-quiet border-b py-2 pr-1 pl-4">
					{onBack && (
						<button
							type="button"
							aria-label="Back"
							onClick={onBack}
							className={`-ml-3 cursor-pointer ${ICON_BUTTON}`}
						>
							<BackLine className="size-5" />
						</button>
					)}
					{picture && <span className="mt-1 mr-2 shrink-0">{picture}</span>}
					<div className="min-w-0 flex-1 py-2">
						<h2
							ref={headingRef}
							id="sheet-title"
							tabIndex={-1}
							className="font-semibold text-ink text-lg leading-6 outline-none"
						>
							{title}
						</h2>
						{note && <p className="text-sm">{note}</p>}
					</div>
					<button
						type="button"
						aria-label="Close"
						onClick={onClose}
						className={`cursor-pointer ${ICON_BUTTON}`}
					>
						<CrossLine className="size-5" />
					</button>
				</header>
				<div
					ref={listRef}
					className="overflow-y-auto overscroll-contain px-4 pb-[calc(1.25rem+var(--safe-bottom))]"
				>
					{children}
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
