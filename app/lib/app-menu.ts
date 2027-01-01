/**
 * The app's two menus and what each shows: Add (from the bottom bar, or the
 * header's button from 700px) and the account (from the name in the header).
 * One view at a time, each with a way back to the one it was opened from.
 */
export type MenuView =
	| "add"
	| "mail"
	| "auto"
	| "strange"
	| "account"
	| "me"
	| "export"
	| "leave";

export type MenuName = "add" | "account";

const VIEWS: Record<
	MenuView,
	{ menu: MenuName; title: string; back?: MenuView }
> = {
	add: { menu: "add", title: "Add receipts" },
	mail: { menu: "add", title: "Forward by email", back: "add" },
	auto: { menu: "add", title: "Forward automatically", back: "mail" },
	strange: { menu: "add", title: "Mail you didn't send?", back: "mail" },
	account: { menu: "account", title: "Account" },
	me: { menu: "account", title: "Your account", back: "account" },
	export: { menu: "account", title: "Export receipts", back: "me" },
	leave: { menu: "account", title: "Delete your account?", back: "me" },
};

export function menuOf(view: MenuView): MenuName {
	return VIEWS[view].menu;
}

export function menuTitle(view: MenuView): string {
	return VIEWS[view].title;
}

export function menuBack(view: MenuView): MenuView | null {
	return VIEWS[view].back ?? null;
}

/** The bars of the scans-left barcode, one per scan of the day's limit. */
const BAR_WIDTHS = [3, 1, 2, 1, 1, 3, 1, 2, 2, 1, 4, 1];

/**
 * One bar per scan, the used ones pale from the right. A limit past
 * `MAX_BARS` gets that many bars and the same share of them left.
 */
export function scanBars(
	remaining: number,
	limit: number,
): { width: number; used: boolean }[] {
	const bars = Math.min(limit, MAX_BARS);
	// Rounded up, so the last scan left still shows a bar.
	const left = limit > 0 ? Math.ceil((remaining / limit) * bars) : 0;
	return Array.from({ length: bars }, (_, i) => ({
		width: BAR_WIDTHS[i % BAR_WIDTHS.length] ?? 1,
		used: i >= left,
	}));
}
const MAX_BARS = 60;

/** The To review count as its small round badge can hold it. */
export function badgeCount(count: number): string {
	return count > 99 ? "99+" : String(count);
}
