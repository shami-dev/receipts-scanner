import { Link } from "react-router";
import { ReceiptSlip, SlipRule } from "~/components/ui/receipt-slip";

/** Decorative bar-chart glyph heights, tallest fourth — purely cosmetic. */
const EMPTY_GLYPH_BARS = [38, 62, 48, 100, 71];

const TITLE = "Nothing to show you yet";
const BODY =
	"This page is built from receipts you've saved — no sample data, no placeholders.";
const ACTION = "Scan your first receipt";

/**
 * `/receipts` when the user has never saved one. The dashboard says the same
 * on a slip of its own (`FirstReceiptSlip`).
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
				<h1 className="font-semibold text-2xl tracking-tight">{TITLE}</h1>
				<p className="text-base text-base-content/70">{BODY}</p>
			</div>
			<Link to="/upload" className="btn btn-primary btn-sm">
				{ACTION}
			</Link>
		</main>
	);
}

/**
 * `/dashboard` when the user has never saved a receipt: a blank slip on the
 * page's tinted ground, where their first one will print. No title row and no
 * period picker — there is no period to pick.
 */
export function FirstReceiptSlip() {
	return (
		// `3.5rem` is the app nav; the negative margins undo the layout's inset, as
		// `DashboardFrame`'s do, and its bottom one on a phone is the Upload
		// button's own space.
		<main className="-mx-3 -mt-4 -mb-20 sm:-mx-4 md:-mb-4 flex min-h-[calc(100dvh-3.5rem)] items-center justify-center bg-slip-ground px-4 py-10">
			<ReceiptSlip label={TITLE}>
				<div className="py-4 text-center">
					<h1 className="text-balance font-sans font-semibold text-2xl tracking-tight">
						{TITLE}
					</h1>
					<p className="mt-3 text-pretty text-slip-muted">{BODY}</p>
					<Link
						to="/upload"
						className="btn btn-primary mt-6 font-sans max-sm:min-h-11"
					>
						{ACTION}
					</Link>
				</div>
				<SlipRule />
				<div aria-hidden="true" className="barcode-stripes h-12 bg-slip-past" />
			</ReceiptSlip>
		</main>
	);
}
