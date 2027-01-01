import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import {
	ownPeriodHref,
	type PeriodHref,
} from "~/components/dashboard/dashboard-stage";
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

/**
 * `/dashboard` when the user has never saved a receipt: a poster with the way
 * to add one, and the outlines of the cards to come.
 */
export function FirstReceipt() {
	return (
		<Counter title="Welcome">
			<FirstReceiptPoster text="What you spend, eat and buy most shows up here." />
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

/** No receipts at all, what the page is for then, and the ways to add one. */
export function FirstReceiptPoster({ text }: { text: string }) {
	const { addReceipts, forwardByEmail } = useShellActions();
	return (
		<Poster scene="first-receipt" title="No receipts yet" text={text}>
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
	hrefOf = ownPeriodHref,
}: {
	name: string;
	nearest: string;
	nearestName: string;
	hrefOf?: PeriodHref;
}) {
	const { addReceipts } = useShellActions();
	return (
		<Poster
			scene="closed-store"
			title={`No receipts in ${name}`}
			text="Found an old one? You can still add it."
		>
			<Link
				to={hrefOf(nearest)}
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

export const DashboardFailed = () => (
	<PageFailed page="Dashboard" title="Couldn't load your spending" />
);

/** The page couldn't be loaded. Asks for it anew, the whole document. */
export function PageFailed({ page, title }: { page: string; title: string }) {
	const { pathname, search } = useLocation();
	return (
		<Counter title={page}>
			<Poster
				scene="unplugged"
				title={title}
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
