import { NavLink, useLocation, useNavigation } from "react-router";
import type { Icon } from "~/components/icons";
import { Badge } from "~/components/ui/badge";
import { pageChangeTarget } from "~/lib/app-shell";
import { describeCount } from "~/lib/format";

export interface NavLinkEntry {
	to: string;
	label: string;
	icon: Icon;
	/** The one filled call-to-action; styled by `primaryClassName`. */
	primary?: boolean;
	/** A count shown as a neutral pill after the label — receipts waiting in To review. */
	count?: number;
}

interface NavLinksProps {
	links: NavLinkEntry[];
	className: string;
	activeClassName: string;
	inactiveClassName: string;
	/**
	 * Replaces `inactiveClassName` on the link whose page is loading, so the
	 * click shows at once (see `pageChangeTarget`). Unset: no pending style.
	 */
	pendingClassName?: string;
	iconClassName: string;
	/** Replaces all three state classes for a `primary` entry. */
	primaryClassName?: string;
	onNavigate?: () => void;
	/** Wraps each link in an `<li>`, for use inside a `<ul>`. */
	asListItems?: boolean;
}

export function NavLinks({
	links,
	className,
	activeClassName,
	inactiveClassName,
	pendingClassName,
	iconClassName,
	primaryClassName,
	onNavigate,
	asListItems = false,
}: NavLinksProps) {
	const { pathname } = useLocation();
	const pendingPathname = pageChangeTarget(useNavigation(), pathname);
	const indexFor = (path: string | null) =>
		path === null
			? -1
			: links.findIndex(({ to }) => path === to || path.startsWith(`${to}/`));
	const activeIndex = indexFor(pathname);
	const pendingIndex = indexFor(pendingPathname);
	return (
		<>
			{links.map(({ to, label, icon: Icon, primary, count }, index) => {
				const link = (
					<NavLink
						key={asListItems ? undefined : to}
						to={to}
						prefetch="intent"
						// Which side the active link is on, so a hover underline can
						// draw toward it (see the desktop `inactiveClassName`).
						data-active-side={
							activeIndex === -1 || activeIndex === index
								? undefined
								: activeIndex < index
									? "left"
									: "right"
						}
						onClick={onNavigate}
						aria-label={
							count && count > 0
								? `${label}, ${describeCount(count, "receipt")}`
								: undefined
						}
						className={({ isActive }) =>
							primary && primaryClassName
								? primaryClassName
								: `${className} ${
										isActive
											? activeClassName
											: index === pendingIndex && pendingClassName
												? pendingClassName
												: inactiveClassName
									}`
						}
					>
						<Icon aria-hidden className={iconClassName} />
						{label}
						{count && count > 0 ? (
							<Badge tone="neutral" aria-hidden>
								{count}
							</Badge>
						) : null}
					</NavLink>
				);
				return asListItems ? <li key={to}>{link}</li> : link;
			})}
		</>
	);
}
