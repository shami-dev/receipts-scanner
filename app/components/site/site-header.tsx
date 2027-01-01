import type { ReactNode } from "react";
import { Link } from "react-router";
import { SlipLine } from "~/components/line-icons";

/** The bar over the pages anyone can open. What is on its right is the child. */
export function SiteHeader({ children }: { children?: ReactNode }) {
	return (
		<header className="site-bar">
			<Link
				to="/"
				className="press-ink flex h-12 items-center gap-2 whitespace-nowrap rounded-key px-3 font-semibold text-ink text-lg tracking-tight"
			>
				<SlipLine className="size-6" />
				Receipts Scanner
			</Link>
			{children}
		</header>
	);
}

/** The way in, or back in for someone who is signed in. */
export function SignInLink({ isSignedIn }: { isSignedIn: boolean }) {
	return (
		<Link
			to={isSignedIn ? "/dashboard" : "/login"}
			prefetch="intent"
			className="btn btn-ghost focus-ring-inset h-12 rounded-key px-3 font-semibold text-base text-ink wide:px-4"
		>
			{isSignedIn ? "Dashboard" : "Sign in"}
		</Link>
	);
}
