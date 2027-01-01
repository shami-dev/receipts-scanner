import type { ReactNode } from "react";
import { BackLine, GoLine, type LineIcon } from "~/components/line-icons";

/**
 * What the menus are printed on, and the pieces printed on it: rows, buttons,
 * and the heading that takes the focus when a view opens. The paper comes out
 * of the bar it belongs to: up out of the bottom bar, or down out of the header.
 */
export function PaperMenu({
	from,
	label,
	children,
}: {
	from: "tabs" | "header";
	label: string;
	children: ReactNode;
}) {
	const up = from === "tabs";
	return (
		<div
			className={`pointer-events-none absolute inset-x-0 z-1 overflow-hidden px-2 ${up ? "bottom-full pt-6" : "top-full pb-6 wide:right-1 wide:left-auto wide:w-95 desk:right-2"}`}
		>
			<div
				className={`pointer-events-auto drop-shadow-[0_0_10px_var(--paper-shadow)] ${up ? "paper-feed-up" : "paper-feed-down"}`}
			>
				{/* Its height is what the window leaves beside the bar, less a strip
				 * of the page to tap. `--menu-top` is the header's lower edge, which
				 * moves with the demo bar and the scroll (`use-app-menu.ts`). */}
				<div
					role="dialog"
					aria-label={label}
					className={`overflow-y-auto overscroll-contain bg-paper px-3 pt-5 pb-5 text-base-content ${up ? "paper-teeth-top max-h-[calc(100dvh-var(--foot)-3rem)]" : "paper-teeth-bottom max-h-[calc(100dvh-var(--menu-top,4rem)-3rem)]"}`}
				>
					{children}
				</div>
			</div>
			<span
				className={`paper-slot absolute inset-x-1 z-2 h-[10px] ${up ? "bottom-0" : "top-0"}`}
			/>
		</div>
	);
}

/** The view's heading. The menu puts the focus on it when the view opens. */
export function PaperHeading({
	children,
	onBack,
}: {
	children: ReactNode;
	onBack?: () => void;
}) {
	const heading = (
		<h2
			data-menu-heading
			tabIndex={-1}
			className="text-balance font-semibold text-ink text-xl tracking-tight outline-none"
		>
			{children}
		</h2>
	);
	if (!onBack) return <div className="px-2">{heading}</div>;
	return (
		<div className="-mt-2 mb-1 flex min-h-11 items-center">
			<button
				type="button"
				aria-label="Back"
				onClick={onBack}
				className="press-ink grid size-11 shrink-0 cursor-pointer place-items-center rounded-key text-ink"
			>
				<BackLine className="size-6" />
			</button>
			{heading}
		</div>
	);
}

const ROW =
	"press-ink flex min-h-14 w-full cursor-pointer items-center gap-4 rounded-key px-2 py-1 text-left font-medium text-lg leading-6 disabled:cursor-not-allowed disabled:opacity-60";

export const PAPER_ROW = `${ROW} text-ink`;
export const PAPER_ROW_DANGER = `${ROW} text-danger-ink`;

/** What stands in a row: an icon or a small picture, the words, and an arrow
 * when the row opens another view. */
export function PaperRowContent({
	icon: Icon,
	picture,
	more = false,
	children,
}: {
	icon?: LineIcon;
	picture?: string;
	more?: boolean;
	children: ReactNode;
}) {
	return (
		<>
			{Icon && <Icon className="size-6 shrink-0" />}
			{picture && (
				<img src={picture} alt="" className="my-1 size-12 shrink-0" />
			)}
			<span className="min-w-0 grow">{children}</span>
			{more && <GoLine className="size-4 shrink-0 opacity-60" />}
		</>
	);
}

export function PaperRule() {
	return <div aria-hidden className="paper-rule mx-2 my-3" />;
}

/** Beside `btn`, which stays on the button itself. */
const PAPER_BUTTON =
	"focus-ring h-13 w-full gap-2 rounded-key font-semibold text-base";

export const PAPER_BUTTON_PRIMARY = `${PAPER_BUTTON} btn-primary`;
export const PAPER_BUTTON_PLAIN = `${PAPER_BUTTON} border-rule bg-transparent text-ink`;
export const PAPER_BUTTON_DANGER = `${PAPER_BUTTON} border-danger bg-danger text-white`;

/** A choice of three, side by side: the group, and a button in it. */
export const PAPER_CHOICES =
	"grid grid-cols-3 gap-[3px] rounded-[13px] bg-ink/9 p-[3px]";
export const PAPER_CHOICE =
	"press-ink flex flex-col items-center justify-center rounded-key font-medium leading-5 disabled:cursor-not-allowed aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-paper";

/** A failure said on the paper itself, beside the button to try again. */
export function PaperError({ children }: { children: ReactNode }) {
	return (
		<p role="alert" className="font-medium text-danger-ink empty:hidden">
			{children}
		</p>
	);
}
