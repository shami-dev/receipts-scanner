import type { ReactNode } from "react";
import { Link } from "react-router";
import { PanelCard } from "~/components/dashboard/panel-card";
import { SubcategoryList } from "~/components/dashboard/subcategory-list";
import {
	CameraIcon,
	CheckCircleIcon,
	CopyIcon,
	EnvelopeIcon,
	FileIcon,
	type Icon,
	ReceiptIcon,
	TrashIcon,
} from "~/components/icons";
import { HeroScheme } from "~/components/marketing/hero-scheme";
import { PriceHistoryCard } from "~/components/prices/price-history-card";
import { auth } from "~/lib/auth.server";
import {
	EXAMPLE_PERIOD,
	EXAMPLE_PRICES,
	EXAMPLE_SUBCATEGORY_ITEMS,
	EXAMPLE_SUBCATEGORY_ROWS,
} from "~/lib/marketing-examples";
import { DAILY_LIMITS } from "~/lib/rate-limit.server";
import { SUBCATEGORIES_BY_CATEGORY } from "~/lib/receipt-taxonomy";
import { MAX_BATCH_FILES } from "~/lib/receipt-upload";
import type { Route } from "./+types/marketing";

export function meta(_: Route.MetaArgs) {
	return [
		{ title: "Receipts Scanner — see what your groceries cost" },
		{
			name: "description",
			content:
				"Receipts Scanner reads every item on your grocery receipts. You check what it read, then see where your money goes, what’s gone up and where it’s cheaper.",
		},
	];
}

/**
 * Public, so no `requireUserMiddleware`: a session only swaps the header's
 * Sign in / Create account for Open dashboard. The scan allowance comes from
 * the limiter itself, so the page can't promise a number the app doesn't keep.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	return {
		signedIn: session !== null,
		dailyScans: DAILY_LIMITS.receipt_upload,
	};
}

const REPO_URL = "https://github.com/shami-dev/receipts-scanner";

const CATEGORY_COUNT = Object.keys(SUBCATEGORIES_BY_CATEGORY).length;
const SUBCATEGORY_COUNT = Object.values(SUBCATEGORIES_BY_CATEGORY).flat()
	.length;

/** Every section's frame: the page's one content width and side inset. */
function Container({ children }: { children: ReactNode }) {
	return (
		<div className="mx-auto w-full max-w-7xl px-4 sm:px-8">{children}</div>
	);
}

function SectionIntro({
	eyebrow,
	title,
	lead,
}: {
	eyebrow?: string;
	title: string;
	lead: string;
}) {
	return (
		<div className="mb-8 flex max-w-160 flex-col gap-3 sm:mb-12 sm:gap-4">
			{eyebrow && (
				<p className="font-mono text-base-content/70 text-xs">{eyebrow}</p>
			)}
			<h2 className="text-balance font-semibold text-2xl tracking-[-0.01em] sm:text-3xl">
				{title}
			</h2>
			<p className="text-pretty text-base text-base-content/70 sm:text-lg">
				{lead}
			</p>
		</div>
	);
}

function IconTile({ icon: Glyph }: { icon: Icon }) {
	return (
		<span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-wash text-primary">
			<Glyph aria-hidden className="h-5 w-5" />
		</span>
	);
}

function Header({ signedIn }: { signedIn: boolean }) {
	return (
		<header className="sticky top-0 z-10 border-hairline border-b bg-base-100">
			<Container>
				<nav
					aria-label="Main"
					className="flex h-14 items-center justify-between gap-4"
				>
					<Link
						to="/"
						className="focus-ring whitespace-nowrap rounded-field font-semibold text-base tracking-[-0.01em]"
					>
						Receipts Scanner
					</Link>
					<div className="flex items-center gap-2">
						{signedIn ? (
							<Link to="/dashboard" className="btn btn-primary btn-sm">
								Open dashboard
							</Link>
						) : (
							<>
								<Link to="/login" className="btn btn-ghost btn-sm">
									Sign in
								</Link>
								{/* Below `sm` the hero's full-width button carries it. */}
								<Link
									to="/register"
									className="btn btn-primary btn-sm hidden sm:inline-flex"
								>
									Create account
								</Link>
							</>
						)}
					</div>
				</nav>
			</Container>
		</header>
	);
}

function Hero({ dailyScans }: { dailyScans: number }) {
	return (
		<section id="hero" className="pt-12 pb-16 sm:pt-18 sm:pb-24">
			<Container>
				<div className="flex flex-col gap-10 lg:gap-12 xl:grid xl:grid-cols-[minmax(0,1fr)_48.5rem] xl:items-center">
					<div className="flex max-w-160 flex-col gap-4 sm:gap-6">
						<h1 className="text-balance font-semibold text-3xl tracking-[-0.02em] sm:text-4xl">
							See what your groceries cost, and what to change
						</h1>
						<p className="text-pretty text-base text-base-content/80 sm:text-lg">
							Receipts Scanner reads every item on your receipts. You check what
							it read, then see where your money goes, what’s gone up and where
							it’s cheaper.
						</p>
						<div className="mt-2 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
							<Link
								to="/register"
								className="btn btn-primary h-12 px-5 text-base"
							>
								Create account
							</Link>
							<a
								href="#what-you-get"
								className="btn btn-outline h-12 border-base-content/60 px-5 text-base"
							>
								See what you get
							</a>
						</div>
						<p className="text-pretty text-base-content/70 text-sm">
							It’s free, with up to {dailyScans} scans a day. Add receipts as
							photos, PDFs or forwarded emails.
						</p>
					</div>
					<HeroScheme />
				</div>
			</Container>
		</section>
	);
}

function FeatureRow({
	title,
	body,
	example,
	exampleFirst = false,
}: {
	title: string;
	body: string;
	example: ReactNode;
	/** From `lg` the example sits left of the words, alternating down the section. */
	exampleFirst?: boolean;
}) {
	return (
		<div
			className={`flex flex-col gap-6 lg:grid lg:items-center lg:gap-16 ${exampleFirst ? "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"}`}
		>
			<div
				className={`flex flex-col gap-3 ${exampleFirst ? "lg:order-last" : ""}`}
			>
				<h3 className="text-balance font-semibold text-lg sm:text-xl">
					{title}
				</h3>
				<p className="text-pretty text-base text-base-content/80">{body}</p>
			</div>
			{example}
		</div>
	);
}

function WhatYouGet() {
	const [priceCard] = EXAMPLE_PRICES.cards;
	return (
		<section
			id="what-you-get"
			className="border-hairline border-y bg-base-200/50 py-16 sm:py-24"
		>
			<Container>
				<SectionIntro
					title="What you get"
					lead="One record of everything you’ve bought, and what you paid for it."
				/>
				<div className="flex flex-col gap-16 sm:gap-24">
					<FeatureRow
						title="Spending down to the product"
						body={`Every item lands in one of ${CATEGORY_COUNT} food categories and ${SUBCATEGORY_COUNT} subcategories. See what dairy cost you this month, then open it to see which dairy.`}
						example={
							<figure
								aria-label="Example: spending by subcategory"
								className="m-0 rounded-box bg-base-100 shadow-sm"
							>
								<PanelCard
									title="By subcategory"
									meta={
										<p className="text-base-content/70 text-xs">
											September · 9 receipts
										</p>
									}
								>
									<SubcategoryList
										rows={EXAMPLE_SUBCATEGORY_ROWS}
										cap={EXAMPLE_SUBCATEGORY_ROWS.length}
										period={EXAMPLE_PERIOD}
										fromIso=""
										toIso=""
										preloadedItems={EXAMPLE_SUBCATEGORY_ITEMS}
									/>
								</PanelCard>
							</figure>
						}
					/>
					<FeatureRow
						exampleFirst
						title="Have I paid this before?"
						body="Every product keeps its price at each store, month by month. See when olive oil went up, and where it costs less."
						example={
							<figure
								aria-label="Example: a product’s price history"
								className="m-0 rounded-box bg-base-100 shadow-sm"
							>
								<PriceHistoryCard
									card={priceCard}
									months={EXAMPLE_PRICES.months}
								/>
							</figure>
						}
					/>
				</div>
			</Container>
		</section>
	);
}

const WAYS_IN: { icon: Icon; title: string; body: string }[] = [
	{
		icon: CameraIcon,
		title: "Take a photo",
		body: `Photograph the paper receipt. Add up to ${MAX_BATCH_FILES} at a time.`,
	},
	{
		icon: FileIcon,
		title: "Choose a PDF",
		body: "Many stores send a PDF receipt by email or in their app. Choose the file and it’s read the same way.",
	},
	{
		icon: EnvelopeIcon,
		title: "Forward the email",
		body: "You get your own receipts address. Forward a receipt email to it and the receipt waits for you.",
	},
];

function AddReceipts() {
	return (
		<section id="add-receipts" className="py-16 sm:py-24">
			<Container>
				<SectionIntro
					title="Add receipts your way"
					lead="However a receipt reaches you, it lands in To review, waiting for you to check it."
				/>
				<ul className="grid gap-4 sm:grid-cols-3 sm:gap-6">
					{WAYS_IN.map(({ icon, title, body }) => (
						<li
							key={title}
							className="flex flex-col gap-3 rounded-box border border-hairline bg-base-100 p-5 sm:p-6"
						>
							<IconTile icon={icon} />
							<h3 className="mt-1 font-semibold text-lg">{title}</h3>
							<p className="text-pretty text-base text-base-content/80">
								{body}
							</p>
						</li>
					))}
				</ul>
			</Container>
		</section>
	);
}

const SAFEGUARDS: { icon: Icon; title: string; body: string }[] = [
	{
		icon: CheckCircleIcon,
		title: "You confirm every receipt",
		body: "What we read is a draft. It only counts towards your spending once you’ve checked each item and saved it.",
	},
	{
		icon: ReceiptIcon,
		title: "Totals are checked",
		body: "If the items don’t add up to the total paid, we show the gap before you save, so a missed item doesn’t slip through.",
	},
	{
		icon: CopyIcon,
		title: "Duplicates are caught first",
		body: "Add the same receipt twice and we spot it before reading it again. It doesn’t spend a scan or count twice.",
	},
	{
		icon: TrashIcon,
		title: "Delete anything",
		body: "Delete a receipt and its photo is deleted too. Your spending updates straight away.",
	},
];

function Trust() {
	return (
		<section id="trust" className="border-hairline border-t py-16 sm:py-24">
			<Container>
				<SectionIntro
					title="Nothing counts until you’ve checked it"
					lead="A misread price should never end up in your spending."
				/>
				<ul className="grid gap-6 sm:grid-cols-2 sm:gap-8 lg:grid-cols-4">
					{SAFEGUARDS.map(({ icon, title, body }) => (
						<li key={title} className="flex flex-col gap-4">
							<IconTile icon={icon} />
							<div className="flex flex-col gap-2">
								<h3 className="font-semibold text-base">{title}</h3>
								<p className="text-pretty text-base text-base-content/80">
									{body}
								</p>
							</div>
						</li>
					))}
				</ul>
			</Container>
		</section>
	);
}

// copy-lexicon-ignore: the "Under the hood" strip is written for engineers and names the stack on purpose (docs/voice-and-tone.md § Brand and product names)
const UNDER_THE_HOOD = {
	parts: [
		{
			title: "Two-pass reading",
			body: "Pass 1 sends the photo to a vision model and gets back a Zod-validated transcription, in integer cents. Pass 2 is a cheap text-only call that files each item into the taxonomy.",
		},
		{
			title: "Reconciliation check",
			body: "Items, discounts and tax must sum to the total paid, to the cent. A gap is shown at review, never rounded away.",
		},
		{
			title: "Extraction bench",
			body: "Prompts and models are scored against 39 hand-verified receipts from 19 stores. Each prompt is versioned by hash, so every run stays comparable.",
		},
	],
	stack: [
		"React Router 8",
		"TypeScript",
		"Turso + Drizzle",
		"Better Auth",
		"Tailwind CSS + daisyUI",
		"Vercel",
	],
};

function UnderTheHood() {
	return (
		<section
			id="under-the-hood"
			className="border-hairline border-y bg-base-200/50 py-16 sm:py-24"
		>
			<Container>
				<SectionIntro
					eyebrow="Under the hood"
					title="How it’s built"
					lead="A side project held to production habits. Three parts worth a look."
				/>
				<ul className="grid gap-6 sm:grid-cols-3 sm:gap-8">
					{UNDER_THE_HOOD.parts.map(({ title, body }) => (
						<li
							key={title}
							className="flex flex-col gap-2 border-hairline border-t pt-4"
						>
							<h3 className="font-semibold text-base">{title}</h3>
							<p className="text-pretty text-base-content/80 text-sm">{body}</p>
						</li>
					))}
				</ul>
				<ul aria-label="Stack" className="mt-8 flex flex-wrap gap-2 sm:mt-10">
					{UNDER_THE_HOOD.stack.map((name) => (
						<li
							key={name}
							className="inline-flex h-6 items-center rounded-md bg-track px-2 font-mono text-base-content/80 text-xs"
						>
							{name}
						</li>
					))}
				</ul>
				<p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-base">
					<a href={REPO_URL} className="focus-ring text-link text-primary">
						Read the code on GitHub
					</a>
					<a
						href={`${REPO_URL}/tree/main/bench`}
						className="focus-ring text-link text-primary"
					>
						Read the bench notes
					</a>
				</p>
			</Container>
		</section>
	);
}

function Start() {
	return (
		<section
			id="start"
			className="flex flex-1 flex-col justify-center py-16 sm:py-24"
		>
			<Container>
				<div className="mx-auto flex max-w-140 flex-col items-center gap-4 text-center">
					<h2 className="text-balance font-semibold text-2xl tracking-[-0.01em] sm:text-3xl">
						Start with the receipt in your pocket
					</h2>
					<p className="text-pretty text-base text-base-content/80 sm:text-lg">
						Create an account, add one receipt and see its items sorted before
						you save it. It’s free.
					</p>
					<Link
						to="/register"
						className="btn btn-primary mt-2 h-12 self-stretch px-5 text-base sm:self-center"
					>
						Create account
					</Link>
					<p className="text-base-content/70 text-sm">
						Already have an account?{" "}
						<Link to="/login" className="focus-ring text-link text-primary">
							Sign in
						</Link>
					</p>
				</div>
			</Container>
		</section>
	);
}

function Footer() {
	return (
		<footer className="border-hairline border-t">
			<Container>
				<div className="flex flex-col gap-3 py-6 text-sm sm:flex-row sm:items-center sm:justify-between">
					<span className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
						<span className="font-semibold">Receipts Scanner</span>
						<span className="text-base-content/70">
							Built by Shamil Khaibullov
						</span>
					</span>
					<span className="flex gap-6 text-base-content/70">
						<a href={REPO_URL} className="focus-ring text-link">
							Source on GitHub
						</a>
						<Link to="/login" className="focus-ring text-link">
							Sign in
						</Link>
					</span>
				</div>
			</Container>
		</footer>
	);
}

export default function Marketing({ loaderData }: Route.ComponentProps) {
	const { signedIn, dailyScans } = loaderData;
	return (
		<div className="flex min-h-screen flex-col bg-base-100">
			<Header signedIn={signedIn} />
			<main className="flex flex-1 flex-col">
				<Hero dailyScans={dailyScans} />
				<WhatYouGet />
				<AddReceipts />
				<Trust />
				<UnderTheHood />
				<Start />
			</main>
			<Footer />
		</div>
	);
}
