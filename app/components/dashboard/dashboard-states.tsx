import { Link } from "react-router";

/** Decorative bar-chart glyph heights, tallest fourth — purely cosmetic. */
const EMPTY_GLYPH_BARS = [38, 62, 48, 100, 71];

/** The "what unlocks at how much data" rows under the empty state. */
const UNLOCKS_AT = [
	{
		when: "One receipt",
		what: "totals, the category breakdown, the grocery split, and drilling all the way down to the products on it.",
	},
	{
		when: "A few per subcategory",
		what: "the Mirror, which shows how much of a subcategory goes to one repeat-bought product.",
	},
	{
		when: "Three months",
		what: "the monthly trend and the annualised figure.",
	},
];

/**
 * Shown in place of the whole dashboard when the user has never saved a
 * receipt. The page is built entirely out of confirmed line items, so there is
 * genuinely nothing to draw until the first one — no sample data, no
 * placeholder numbers (see `docs/dashboard-design-audit.md` §2.6).
 */
export function DashboardEmptyState() {
	return (
		// `5rem` ≈ the app nav + the layout's `p-4` above this <main>; loose on
		// purpose so the centred block never overflows into the nav.
		<main className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-lg flex-col items-center justify-center gap-6 py-10 text-center">
			<div
				className="flex h-12 items-end gap-1.5 opacity-25"
				aria-hidden="true"
			>
				{EMPTY_GLYPH_BARS.map((height, i) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative list
						key={i}
						className="w-3 rounded-field bg-base-content"
						style={{ height: `${height}%` }}
					/>
				))}
			</div>
			<div className="flex flex-col gap-3">
				<h1 className="font-semibold text-2xl tracking-tight">
					Nothing to show you yet
				</h1>
				<p className="text-base-content/75 text-base">
					This page is built entirely out of receipts you've reviewed and saved
					— so until there's a first one, there is genuinely nothing here to
					draw. No sample data, no placeholder numbers.
				</p>
			</div>
			<Link to="/upload" className="btn btn-primary btn-sm">
				Scan your first receipt
			</Link>
			<div className="mt-2 flex w-full flex-col gap-2.5 rounded-box bg-base-200 px-5 py-4 text-left">
				<span className="font-mono text-xs text-base-content/80 uppercase tracking-wide">
					What shows up, and when
				</span>
				<ul className="flex flex-col gap-2 text-base-content/80 text-sm">
					{UNLOCKS_AT.map((row) => (
						<li key={row.when} className="flex gap-2">
							<span aria-hidden="true" className="text-base-content/40">
								•
							</span>
							<span>
								<span className="font-medium">{row.when}</span> — {row.what}
							</span>
						</li>
					))}
				</ul>
			</div>
		</main>
	);
}

/**
 * An advisory `sm:hidden` banner — the dashboard's take on Flow B's
 * `ReviewSmallScreenNote`. The page lays a breakdown, a trend and several
 * comparisons out side by side, which collapse to a long scroll on a phone.
 * It states the constraint and gets out of the way: the dashboard still
 * renders in full below it, so this is an advisory, not a stop.
 */
export function DashboardSmallScreenNote() {
	return (
		<section className="flex flex-col gap-2 rounded-box border border-base-300 bg-base-200/50 px-4 py-3.5 sm:hidden">
			<p className="font-medium text-base">Works best on a larger screen</p>
			<p className="text-base-content/70 text-sm">
				The dashboard puts a breakdown, a trend and a set of comparisons side by
				side — on a phone they stack into a column you'll scroll for a while.
				Everything still works here; it's just easier on a laptop.
			</p>
		</section>
	);
}
