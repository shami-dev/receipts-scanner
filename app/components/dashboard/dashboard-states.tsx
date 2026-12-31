import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { FoodPicture } from "~/components/food-picture";
import { PlusLine } from "~/components/line-icons";
import { useShellActions } from "~/components/shell/shell-actions";
import {
	POSTER_BUTTON_PLAIN,
	POSTER_BUTTON_PRIMARY,
	POSTER_BUTTON_QUIET,
	Poster,
} from "~/components/ui/poster";
import type { FoodPicture as FoodPictureName } from "~/lib/foods";

/** Decorative bar-chart glyph heights, tallest fourth — purely cosmetic. */
const EMPTY_GLYPH_BARS = [38, 62, 48, 100, 71];

const TITLE = "Nothing to show you yet";
const BODY =
	"This page is built from receipts you've saved — no sample data, no placeholders.";
const ACTION = "Scan your first receipt";

/**
 * `/receipts` when the user has never saved one. The dashboard has a poster
 * of its own (`FirstReceipt`).
 */
export function DashboardEmptyState() {
	return (
		// What the bars and the layout's own inset leave.
		<main className="mx-auto flex min-h-[calc(100dvh-var(--bars)-2rem)] max-w-lg flex-col items-center justify-center gap-6 py-10 text-center">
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
 * `/dashboard` when the user has never saved a receipt: a poster with the way
 * to add one, and the outlines of the cards to come.
 */
export function FirstReceipt() {
	const { addReceipts, forwardByEmail } = useShellActions();
	return (
		<Counter title="Welcome">
			<Poster
				scene="first-receipt"
				title="No receipts yet"
				text="Take a photo of your first one. Your shopping shows up here right away."
			>
				<button
					type="button"
					onClick={addReceipts}
					className={`btn ${POSTER_BUTTON_PRIMARY}`}
				>
					<PlusLine className="size-5" />
					Add receipts
				</button>
				{forwardByEmail && (
					<button
						type="button"
						onClick={forwardByEmail}
						className={`btn ${POSTER_BUTTON_QUIET}`}
					>
						Forward by email
					</button>
				)}
			</Poster>
			<ul className="mt-4 grid grid-cols-2 gap-2 wide:grid-cols-3">
				{CARDS_TO_COME.map(({ name, pictures }) => (
					<li
						key={name}
						className="flex aspect-5/4 flex-col justify-between rounded-2xl border border-rule/70 border-dashed p-3"
					>
						<span className="font-medium text-sm">{name}</span>
						<span className="flex items-end gap-2 opacity-55">
							{pictures.map((picture) => (
								<FoodPicture
									key={picture}
									name={picture}
									className="h-9 w-auto"
								/>
							))}
						</span>
					</li>
				))}
			</ul>
		</Counter>
	);
}

const CARDS_TO_COME: { name: string; pictures: FoodPictureName[] }[] = [
	{ name: "Meat and fish", pictures: ["hen", "redfish"] },
	{ name: "Drinks", pictures: ["water", "juice"] },
	{ name: "Bought often", pictures: ["egg", "bread"] },
	{ name: "Prices", pictures: ["coffee", "honey"] },
	{ name: "Fruit and veg", pictures: ["tomato", "banana"] },
	{ name: "Nuts", pictures: ["walnut", "cashew"] },
];

/** A month or year with nothing in it, and the nearest one that has. */
export function NoReceiptsInPeriod({
	name,
	nearest,
	nearestName,
}: {
	name: string;
	nearest: string;
	nearestName: string;
}) {
	const { addReceipts } = useShellActions();
	return (
		<Poster
			scene="closed-store"
			title={`No receipts in ${name}`}
			text="Found an old one? You can still add it."
		>
			<Link
				to={`?period=${nearest}`}
				replace
				className={`btn ${POSTER_BUTTON_PLAIN}`}
			>
				Show {nearestName}
			</Link>
			{addReceipts && (
				<button
					type="button"
					onClick={addReceipts}
					className={`btn ${POSTER_BUTTON_QUIET}`}
				>
					Add receipts
				</button>
			)}
		</Poster>
	);
}

/** The page couldn't be loaded. Asks for it anew, the whole document. */
export function DashboardFailed() {
	const { pathname, search } = useLocation();
	return (
		<Counter title="Dashboard">
			<Poster
				scene="unplugged"
				title="Couldn't load your spending"
				text="Check your connection and try again."
			>
				<Link
					to={{ pathname, search }}
					reloadDocument
					className={`btn ${POSTER_BUTTON_PRIMARY}`}
				>
					Try again
				</Link>
			</Poster>
		</Counter>
	);
}

/** The counter with no cards beside it, as tall as the window leaves. */
function Counter({ title, children }: { title: string; children: ReactNode }) {
	return (
		<main className="-mx-3 -my-4 min-h-[calc(100dvh-var(--bars))] bg-band px-3 pt-3 pb-8 sm:-mx-4 wide:pt-8">
			<div className="mx-auto max-w-lg">
				<h1 className="mb-3 flex min-h-11 items-center pl-1 font-semibold text-2xl text-ink tracking-tight">
					{title}
				</h1>
				{children}
			</div>
		</main>
	);
}
