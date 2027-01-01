import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Barcode } from "~/components/site/barcode";
import { useAuthPages } from "./auth-pages";

/** Under the page's own button: the way back, or another one. */
export const AUTH_SECOND_BUTTON =
	"btn-ghost btn-block focus-ring mt-1 h-11 rounded-key font-medium text-base text-ink";

export const AUTH_BUTTON =
	"btn-primary btn-block focus-ring mt-5 h-[50px] rounded-key font-semibold text-base";

/**
 * The receipt an account page is printed on. Coming from another of them it is
 * fed out of the bar, and its title takes the focus, so that a screen reader
 * says where one is.
 */
export function AuthPaper({
	title,
	note,
	picture,
	hasBarcode = true,
	children,
}: {
	title: string;
	note?: ReactNode;
	/** The address of a drawing over the title. */
	picture?: string;
	/** Left out where a password has its own. */
	hasBarcode?: boolean;
	children: ReactNode;
}) {
	const { isNext } = useAuthPages();
	// As it was when the paper came: it isn't fed out again later.
	const [isFed] = useState(isNext);
	const titleRef = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		if (isFed) titleRef.current?.focus({ preventScroll: true });
	}, [isFed]);

	return (
		<div className="pass" data-fed={isFed || undefined}>
			<div className="ticket">
				{picture && <img src={picture} alt="" className="mx-auto mt-1 mb-4" />}
				<h1
					ref={titleRef}
					tabIndex={-1}
					className="text-balance font-semibold text-2xl text-ink tracking-tight outline-none"
				>
					{title}
				</h1>
				{note && (
					<p className="mt-1 text-base text-base-content [overflow-wrap:anywhere]">
						{note}
					</p>
				)}
				{children}
				{hasBarcode && <Barcode count={56} className="pass-code" />}
			</div>
		</div>
	);
}

export const BackToSignIn = () => (
	<Link to="/login" className={`btn ${AUTH_SECOND_BUTTON}`}>
		Back to sign in
	</Link>
);
