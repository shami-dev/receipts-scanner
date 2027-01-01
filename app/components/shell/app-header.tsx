import type { ReactNode, Ref } from "react";
import { Link, NavLink } from "react-router";
import { PersonLine, PlusLine, SlipLine } from "~/components/line-icons";
import { PAGE_LINKS, pageLinkName } from "~/components/shell/page-links";
import { badgeCount } from "~/lib/app-menu";

const PAGE_LINK =
	"focus-ring-inset relative flex items-center gap-2 whitespace-nowrap px-3 font-medium text-[1.0625rem] hover:text-ink desk:px-4";

const UNDERLINE =
	"after:absolute after:inset-x-3 after:-bottom-px after:h-[3px] after:rounded-t-[3px] after:bg-ink desk:after:inset-x-4";

const ADD =
	"focus-ring group hidden h-11 gap-1 rounded-key pr-4 pl-3 font-semibold text-[1.0625rem] wide:inline-flex";

/**
 * The bar at the top. On a phone it has the name and the account, and scrolls
 * away with the page: the links are in the bar at the bottom. From 700px it
 * stays and holds the links and Add receipts too.
 */
export function AppHeader({
	ref,
	account,
	waiting,
	loadingPath,
	demo,
	calmAdd,
	accountOpen,
	addOpen,
	onAccount,
	onAdd,
	inert,
	children,
}: {
	ref: Ref<HTMLElement>;
	/** What the account button says. */
	account: string;
	waiting: number;
	/** The page being loaded, marked before it lands. */
	loadingPath: string | null;
	demo: boolean;
	/** Add in outline, on a page whose own button is the one to press. */
	calmAdd: boolean;
	accountOpen: boolean;
	addOpen: boolean;
	onAccount: () => void;
	onAdd: () => void;
	/** While Add is open on a phone, which belongs to the bottom bar. */
	inert: boolean;
	/** The paper that comes out of the bar. */
	children: ReactNode;
}) {
	const add = (
		<>
			<PlusLine className="size-6 transition-[rotate] group-aria-expanded:rotate-45 motion-reduce:transition-none" />
			Add receipts
		</>
	);
	const addClass = `${ADD} ${
		addOpen
			? "border-ink bg-ink text-card"
			: calmAdd
				? "border-rule bg-transparent text-ink"
				: "btn-primary"
	}`;

	return (
		<header
			ref={ref}
			data-app-header
			inert={inert}
			className={`relative flex h-14 items-center border-hairline border-b bg-card px-1 wide:sticky wide:top-0 wide:h-16 wide:px-3 desk:pr-5 ${accountOpen || addOpen ? "z-60" : "z-40"}`}
		>
			<Link
				to="/dashboard"
				prefetch="intent"
				className="press-ink flex h-12 shrink-0 items-center gap-2 whitespace-nowrap rounded-key px-3 font-semibold text-ink text-lg tracking-tight wide:hidden"
			>
				<SlipLine className="size-6" />
				Receipts Scanner
			</Link>

			<nav aria-label="Pages" className="hidden self-stretch wide:flex">
				{PAGE_LINKS.map(({ to, label, icon: Icon, counts }) => (
					<NavLink
						key={to}
						to={to}
						prefetch="intent"
						aria-label={counts ? pageLinkName(label, waiting) : undefined}
						className={({ isActive }) =>
							`${PAGE_LINK} ${
								isActive
									? `text-ink font-semibold ${UNDERLINE}`
									: loadingPath === to
										? `text-ink ${UNDERLINE} after:opacity-40`
										: ""
							}`
						}
					>
						<Icon className="hidden size-6 desk:block" />
						{label}
						{counts && waiting > 0 && (
							<b className="h-6 min-w-6 rounded-full bg-ink px-1 text-center font-mono font-semibold text-card text-sm leading-6 tracking-tighter">
								{badgeCount(waiting)}
							</b>
						)}
					</NavLink>
				))}
			</nav>

			<button
				type="button"
				data-menu-button="account"
				aria-haspopup="dialog"
				aria-expanded={accountOpen}
				onClick={onAccount}
				className="press-ink ml-auto flex h-12 min-w-0 cursor-pointer items-center gap-2 rounded-key px-3 font-medium text-[1.0625rem] text-ink aria-expanded:bg-page"
			>
				<PersonLine className="size-6 shrink-0" />
				<span className="max-w-48 truncate">{account}</span>
			</button>
			{demo ? (
				// Nothing can be added to the sample receipts; the page says so.
				<Link to="/upload" className={`btn ml-1 ${addClass}`}>
					{add}
				</Link>
			) : (
				<button
					type="button"
					data-menu-button="add"
					aria-haspopup="dialog"
					aria-expanded={addOpen}
					onClick={onAdd}
					className={`btn ml-1 ${addClass}`}
				>
					{add}
				</button>
			)}
			{children}
		</header>
	);
}
