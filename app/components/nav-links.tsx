import { NavLink } from "react-router";
import type { Icon } from "~/components/icons";

export interface NavLinkEntry {
	to: string;
	label: string;
	icon: Icon;
	/** The one filled call-to-action; styled by `primaryClassName`. */
	primary?: boolean;
}

interface NavLinksProps {
	links: NavLinkEntry[];
	className: string;
	activeClassName: string;
	inactiveClassName: string;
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
	iconClassName,
	primaryClassName,
	onNavigate,
	asListItems = false,
}: NavLinksProps) {
	return (
		<>
			{links.map(({ to, label, icon: Icon, primary }) => {
				const link = (
					<NavLink
						key={asListItems ? undefined : to}
						to={to}
						onClick={onNavigate}
						className={({ isActive }) =>
							primary && primaryClassName
								? primaryClassName
								: `${className} ${isActive ? activeClassName : inactiveClassName}`
						}
					>
						<Icon aria-hidden className={iconClassName} />
						{label}
					</NavLink>
				);
				return asListItems ? <li key={to}>{link}</li> : link;
			})}
		</>
	);
}
