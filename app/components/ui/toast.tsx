import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { CrossLine } from "~/components/line-icons";
import {
	TOAST_PICTURES,
	type ToastPicture,
} from "~/components/ui/toast-pictures";
import {
	joinToastQueue,
	type QueuedToast,
	serverToastQueue,
	subscribeToToasts,
	toastQueue,
} from "~/components/ui/toast-queue";

/**
 * A short message printed on a coloured slip of paper by the app's bar: up out
 * of the bottom one on a phone, down out of the header from 700px. The look is
 * in `styles/shell.css`. One shows at a time (`toast-queue.ts`).
 *
 * `success` (green) and `neutral` (slate) say how something went that the page
 * shows anyway: the receipt is in the total, or gone from the list. They close
 * after 6 seconds, so missing one loses nothing.
 *
 * `warning` (amber: have a look) and `error` (red: it failed) are the only
 * record of what happened, so they stay until closed, or until the next attempt
 * clears them.
 *
 * Not for what belongs next to a field, or has to be read at leisure: that
 * stands on the page.
 */
export type ToastTone = "success" | "neutral" | "warning" | "error";

/** One thing to do about it: a page to open, or something to run. */
export type ToastAction =
	| { label: string; to: string }
	| { label: string; onClick: () => void };

interface ToastProps {
	tone?: ToastTone;
	picture: ToastPicture;
	/** What happened, in a few words. No full stop. */
	title: string;
	/** One more sentence, when the title leaves a question. */
	text?: string;
	action?: ToastAction;
	/**
	 * Stays until closed whatever the tone, and lets every other toast go first:
	 * for something that happened while the user was away (the email notice),
	 * which they may not be looking at when it appears.
	 */
	patient?: boolean;
	/** Called when its time is up and by its buttons. Unmount the toast here. */
	onDismiss: () => void;
}

const STAYS: ReadonlySet<ToastTone> = new Set(["warning", "error"]);

export function Toast({
	tone = "neutral",
	patient = false,
	...rest
}: ToastProps) {
	const id = useId();
	useEffect(() => joinToastQueue({ id, tone, patient }), [id, tone, patient]);
	const queue = useSyncExternalStore(
		subscribeToToasts,
		toastQueue,
		serverToastQueue,
	);
	const place = queue.findIndex((waiting) => waiting.id === id);
	// Not in the queue yet, on the server and in the first render: a page's own
	// message shows right away, one that can wait doesn't.
	if (place === -1 ? patient || queue.length > 0 : place > 0) return null;
	return (
		<ToastSlip
			tone={tone}
			stays={patient || STAYS.has(tone)}
			next={queue[1] ?? null}
			{...rest}
		/>
	);
}

function ToastSlip({
	tone,
	picture,
	title,
	text,
	action,
	stays,
	next,
	onDismiss,
}: Omit<ToastProps, "patient" | "tone"> & {
	tone: ToastTone;
	stays: boolean;
	next: QueuedToast | null;
}) {
	// The timer is the barcode's own animation, listened to here and not with
	// `onAnimationEnd`, so the paper sliding in can't be mistaken for it.
	const fuseRef = useRef<HTMLSpanElement>(null);
	const dismiss = useRef(onDismiss);
	dismiss.current = onDismiss;
	useEffect(() => {
		const fuse = fuseRef.current;
		if (!fuse) return;
		const onEnd = () => dismiss.current();
		// On a slow first load it can run out before this script is there to hear.
		if (fuse.getAnimations().some((burn) => burn.playState === "finished")) {
			onEnd();
			return;
		}
		fuse.addEventListener("animationend", onEnd);
		return () => fuse.removeEventListener("animationend", onEnd);
	}, []);

	const words = (
		<div className={`min-w-0 text-pretty ${stays ? "pt-1" : "self-center"}`}>
			<b className="block font-semibold text-[1.0625rem] leading-6">{title}</b>
			{text && <span className="block text-[0.9375rem] leading-5">{text}</span>}
		</div>
	);
	const drawing = (
		<img src={TOAST_PICTURES[picture]} alt="" className="size-12" />
	);
	const paper = `toast-paper relative grid gap-x-3 px-3 ${
		stays
			? "grid-cols-[3rem_minmax(0,1fr)_auto] pt-4 pb-6 wide:pt-6"
			: "min-h-19 grid-cols-[3rem_minmax(0,1fr)_auto] pt-3 pb-7 wide:pt-5"
	}`;

	// Amber and red interrupt a screen reader; the rest waits its turn.
	const Region = STAYS.has(tone) ? "div" : "output";
	return (
		<div className="toast-tray" data-more={next ? true : undefined}>
			<Region
				role={STAYS.has(tone) ? "alert" : undefined}
				className="toast-slip block"
			>
				{next && (
					<span
						aria-hidden
						data-tone={next.tone}
						className="toast-paper -top-3 wide:-bottom-3 absolute inset-x-2 -z-1 h-10 wide:top-auto"
					/>
				)}
				<div data-tone={tone} className={paper}>
					{drawing}
					{words}
					{stays ? (
						<button
							type="button"
							aria-label="Close"
							onClick={onDismiss}
							className="toast-press -mt-1 grid size-11 cursor-pointer place-items-center rounded-key"
						>
							<CrossLine className="size-5" />
						</button>
					) : (
						action && (
							<ToastActionButton
								action={action}
								onDone={onDismiss}
								className="toast-press -my-1 flex min-h-12 min-w-19 cursor-pointer items-center justify-center border-current/60 border-l-2 border-dashed pr-2 pl-3 font-semibold text-[1.0625rem]"
							/>
						)
					)}
					{stays && action && (
						<ToastActionButton
							action={action}
							onDone={onDismiss}
							className="toast-press toast-deed col-start-2 mt-3 flex min-h-11 cursor-pointer items-center justify-self-start rounded-key px-4 font-semibold"
						/>
					)}
					{!stays && (
						<span
							ref={fuseRef}
							aria-hidden
							className="toast-fuse absolute inset-x-3 bottom-3 h-[5px] opacity-75"
						/>
					)}
				</div>
			</Region>
			<span
				aria-hidden
				className="paper-slot absolute inset-x-1 bottom-0 h-[10px] wide:inset-x-0 wide:top-0 wide:bottom-auto"
			/>
		</div>
	);
}

/** Either kind of action closes the toast: what it does is the answer to it. */
function ToastActionButton({
	action,
	onDone,
	className,
}: {
	action: ToastAction;
	onDone: () => void;
	className: string;
}) {
	if ("to" in action) {
		return (
			<Link
				to={action.to}
				prefetch="intent"
				className={className}
				onClick={onDone}
			>
				{action.label}
			</Link>
		);
	}
	return (
		<button
			type="button"
			className={`cursor-pointer ${className}`}
			onClick={() => {
				onDone();
				action.onClick();
			}}
		>
			{action.label}
		</button>
	);
}
