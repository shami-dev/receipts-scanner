import type { ReactNode } from "react";
import closedStore from "~/assets/pictures/scene-closed-store.svg";
import firstReceipt from "~/assets/pictures/scene-first-receipt.svg";
import lost from "~/assets/pictures/scene-lost.svg";
import unplugged from "~/assets/pictures/scene-unplugged.svg";

const SCENES = {
	"first-receipt": firstReceipt,
	"closed-store": closedStore,
	unplugged,
	lost,
} as const;

/**
 * A page with nothing on it, printed as a poster: a scene of our own animals,
 * what is going on, and what to do about it. The buttons are the children.
 */
export function Poster({
	scene,
	title,
	text,
	heading: Heading = "h2",
	children,
}: {
	scene: keyof typeof SCENES;
	title: string;
	text: string;
	/** `h1` where the poster is the whole page. */
	heading?: "h1" | "h2";
	children: ReactNode;
}) {
	return (
		<div className="drop-shadow-[0_6px_14px_var(--paper-shadow)]">
			<div className="paper-teeth-both bg-paper pb-8 text-center">
				<img src={SCENES[scene]} alt="" data-scene={scene} className="scene" />
				<div className="px-5 pt-5 wide:px-10">
					<Heading className="text-balance font-semibold text-ink text-xl">
						{title}
					</Heading>
					<p className="mx-auto mt-1 mb-5 max-w-80 text-balance">{text}</p>
					{children}
				</div>
			</div>
		</div>
	);
}

const POSTER_BUTTON =
	"btn-block focus-ring h-13 gap-2 rounded-key font-semibold text-base";

export const POSTER_BUTTON_PRIMARY = `${POSTER_BUTTON} btn-primary`;
export const POSTER_BUTTON_PLAIN = `${POSTER_BUTTON} border-rule bg-transparent text-ink`;
export const POSTER_BUTTON_QUIET = `${POSTER_BUTTON} btn-ghost mt-1 text-ink`;
