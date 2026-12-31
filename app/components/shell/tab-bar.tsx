import { Link, NavLink } from "react-router";
import { PlusLine } from "~/components/line-icons";
import { PAGE_LINKS, pageLinkName } from "~/components/shell/page-links";
import { badgeCount } from "~/lib/app-menu";

const TAB =
	"press-ink group relative flex h-16 min-w-11 flex-auto cursor-pointer flex-col items-center gap-px whitespace-nowrap rounded-key px-px pt-2 font-medium text-[clamp(0.875rem,4vw,1rem)] leading-5 tracking-tight";

/** The mark at the bar's edge over the open page, paler while it loads. */
const MARK =
	"before:absolute before:-top-px before:left-1/2 before:h-[3px] before:w-11 before:-translate-x-1/2 before:rounded-b-[3px] before:bg-ink";

/**
 * The phone's menu: the pages and Add, in reach of a thumb. The labels grow
 * with the phone, 14px at 320px wide and 16px from 400px. Hidden from 700px,
 * where the header holds the same links, and on a screen with a bar of its own.
 */
export function TabBar({
	waiting,
	loadingPath,
	demo,
	onUpload,
	addOpen,
	onAdd,
	inert,
	children,
}: {
	waiting: number;
	/** The page being loaded, marked before it lands. */
	loadingPath: string | null;
	demo: boolean;
	onUpload: boolean;
	addOpen: boolean;
	onAdd: () => void;
	/** While the account menu is open, which belongs to the header. */
	inert: boolean;
	/** The paper that comes out of the bar. */
	children: React.ReactNode;
}) {
	const [first, second, ...rest] = PAGE_LINKS.map(
		({ to, label, icon: Icon, counts }) => (
			<NavLink
				key={to}
				to={to}
				prefetch="intent"
				aria-label={counts ? pageLinkName(label, waiting) : undefined}
				className={({ isActive }) =>
					`${TAB} ${
						isActive && !addOpen
							? `text-ink font-semibold ${MARK}`
							: loadingPath === to
								? `text-ink ${MARK} before:opacity-40`
								: ""
					}`
				}
			>
				<span className="relative grid h-8 place-items-center">
					<Icon className="size-7" strokeWidth={1.9} />
					{counts && waiting > 0 && (
						<b className="absolute -top-1 left-[calc(50%+4px)] h-5 min-w-5 rounded-full bg-ink px-1 text-center font-mono font-semibold text-card text-sm leading-5 tracking-tighter ring-2 ring-card">
							{badgeCount(waiting)}
						</b>
					)}
				</span>
				{label}
			</NavLink>
		),
	);

	const add = (
		<>
			<span className="grid h-8 w-13 place-items-center rounded-key bg-primary text-primary-content transition-colors group-aria-expanded:bg-ink group-aria-expanded:text-card">
				<PlusLine className="size-6 transition-[rotate] group-aria-expanded:rotate-45 motion-reduce:transition-none" />
			</span>
			Add
		</>
	);
	const addClass = `${TAB} text-ink ${onUpload && !addOpen ? `font-semibold ${MARK}` : ""}`;

	return (
		<nav
			data-tab-bar
			aria-label="Pages"
			inert={inert}
			className={`fixed inset-x-0 bottom-0 flex h-[calc(66px+var(--safe-bottom))] border-hairline border-t bg-card px-[calc(2px+env(safe-area-inset-left,0px))] pb-(--safe-bottom) wide:hidden ${addOpen ? "z-60" : "z-40"}`}
		>
			{first}
			{second}
			{demo ? (
				// Nothing can be added to the sample receipts; the page says so.
				<Link to="/upload" aria-label="Add receipts" className={addClass}>
					{add}
				</Link>
			) : (
				<button
					type="button"
					data-menu-button="add"
					aria-label="Add receipts"
					aria-haspopup="dialog"
					aria-expanded={addOpen}
					onClick={onAdd}
					className={`cursor-pointer ${addClass}`}
				>
					{add}
				</button>
			)}
			{rest}
			{children}
		</nav>
	);
}
