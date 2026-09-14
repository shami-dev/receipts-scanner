import { Link } from "react-router";

/** Decorative bar-chart glyph heights, tallest fourth — purely cosmetic. */
const EMPTY_GLYPH_BARS = [38, 62, 48, 100, 71];

/**
 * Shown in place of the whole dashboard when the user has never saved a
 * receipt (see `docs/dashboard-design-audit.md` §2.6).
 */
export function DashboardEmptyState() {
	return (
		// `5rem` ≈ the app nav + the layout's `p-4` above this <main>; loose on
		// purpose so the centred block never overflows into the nav.
		<main className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-lg flex-col items-center justify-center gap-6 py-10 text-center">
			<div className="flex h-12 items-end gap-2 opacity-25" aria-hidden="true">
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
				<p className="text-base text-base-content/70">
					This page is built from receipts you've saved — no sample data, no
					placeholders.
				</p>
			</div>
			<Link to="/upload" className="btn btn-primary btn-sm">
				Scan your first receipt
			</Link>
		</main>
	);
}
