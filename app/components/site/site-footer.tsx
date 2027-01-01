import { NavLink } from "react-router";

export function SiteFooter() {
	return (
		<footer className="site-foot">
			<p>Built by Shamil Khaibullov</p>
			<NavLink
				to="/privacy"
				className={({ isActive }) =>
					`focus-ring-inset flex min-h-12 items-center rounded-key px-1 ${
						isActive
							? "font-semibold text-ink"
							: "underline underline-offset-[3px] hover:text-ink"
					}`
				}
			>
				Privacy
			</NavLink>
		</footer>
	);
}
