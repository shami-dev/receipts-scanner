import type { ReactNode } from "react";
import { data, Link } from "react-router";
import {
	CameraIcon,
	EnvelopeIcon,
	FileIcon,
	type Icon,
} from "~/components/icons";
import { HeroScheme } from "~/components/marketing/hero-scheme";
import { FlashToast } from "~/components/ui/flash-toast";
import { auth } from "~/lib/auth.server";
import { readFlash } from "~/lib/flash.server";
import { DAILY_LIMITS } from "~/lib/rate-limit.server";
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
 * Sign in / Create account for Open dashboard, and leaves the demo out. The
 * scan allowance comes from the limiter itself, so the page can't promise a
 * number the app doesn't keep. The one flash that lands here is a deleted
 * account's.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const [session, { toast, headers }] = await Promise.all([
		auth.api.getSession({ headers: request.headers }),
		readFlash(request),
	]);
	return data(
		{
			signedIn: session !== null,
			dailyScans: DAILY_LIMITS.receipt_upload,
			toast,
		},
		{ headers },
	);
}

const REPO_URL = "https://github.com/shami-dev/receipts-scanner";

/** Every section's frame: the page's one content width and side inset. */
function Container({ children }: { children: ReactNode }) {
	return (
		<div className="mx-auto w-full max-w-7xl px-4 sm:px-8">{children}</div>
	);
}

function SectionIntro({ title, lead }: { title: string; lead: string }) {
	return (
		<div className="mb-8 flex max-w-160 flex-col gap-3 sm:mb-12 sm:gap-4">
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
		<span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-wash text-primary-ink">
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

function Hero({
	signedIn,
	dailyScans,
}: {
	signedIn: boolean;
	dailyScans: number;
}) {
	return (
		<section id="hero" className="pt-12 pb-16 sm:pt-18 sm:pb-24">
			<Container>
				<div className="flex flex-col gap-10 lg:gap-12 xl:grid xl:grid-cols-[minmax(0,1fr)_48.5rem] xl:items-center">
					<div className="flex max-w-160 flex-col gap-4 sm:gap-6">
						<h1 className="text-balance font-semibold text-3xl tracking-[-0.02em] sm:text-4xl">
							See what your groceries cost, and what to change
						</h1>
						<p className="text-pretty text-base text-base-content/80 sm:text-lg">
							It reads every item on your grocery receipts, so you see your
							spending down to the product.
						</p>
						<div className="mt-2 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
							<Link
								to="/register"
								className="btn btn-primary h-12 px-5 text-sm"
							>
								Create account
							</Link>
							{signedIn ? null : (
								// A full page load, never prefetched: the GET sets the demo cookie.
								<Link
									to="/demo"
									reloadDocument
									prefetch="none"
									className="btn btn-outline h-12 border-base-content/60 px-5 text-sm"
								>
									Try the demo
								</Link>
							)}
							<a
								href="#add-receipts"
								className="btn btn-outline h-12 border-base-content/60 px-5 text-sm"
							>
								Ways to add receipts
							</a>
						</div>
						<p className="text-pretty text-base-content/70 text-sm">
							It’s free, with up to {dailyScans} scans a day.
							{signedIn
								? null
								: " The demo uses sample receipts and needs no account."}
						</p>
					</div>
					<HeroScheme />
				</div>
			</Container>
		</section>
	);
}

const WAYS_IN: { icon: Icon; title: string; forWhat: string; body: string }[] =
	[
		{
			icon: CameraIcon,
			title: "Take a photo",
			forWhat: "For paper receipts",
			body: `Photograph the receipt with your phone. You can add up to ${MAX_BATCH_FILES} at a time.`,
		},
		{
			icon: FileIcon,
			title: "Choose a PDF",
			forWhat: "For receipts in a store’s app or email",
			body: "Save the PDF the store gives you, then choose the file. It’s read the same way as a photo.",
		},
		{
			icon: EnvelopeIcon,
			title: "Forward the email",
			forWhat: "For receipts sent to your inbox",
			body: "You get your own receipts address. Forward the receipt email to it — there’s nothing to download.",
		},
	];

function AddReceipts() {
	return (
		<section
			id="add-receipts"
			className="border-hairline border-y bg-base-200/50 py-16 sm:py-24"
		>
			<Container>
				<SectionIntro
					title="Three ways to add a receipt"
					lead="Use whichever fits the receipt in front of you. Each one ends up in To review, where you check it before it counts."
				/>
				<ol className="grid gap-4 sm:grid-cols-3 sm:gap-6">
					{WAYS_IN.map(({ icon, title, forWhat, body }, i) => (
						<li
							key={title}
							className="flex flex-col gap-3 rounded-box border border-hairline bg-base-100 p-5 shadow-sm sm:p-6"
						>
							<div className="flex items-center justify-between">
								<IconTile icon={icon} />
								<span
									aria-hidden="true"
									className="text-base-content/70 text-sm tabular-nums"
								>
									{i + 1}
								</span>
							</div>
							<div className="mt-1 flex flex-col gap-1">
								<h3 className="font-semibold text-lg">{title}</h3>
								<p className="font-medium text-base-content/70 text-sm">
									{forWhat}
								</p>
							</div>
							<p className="text-pretty text-base text-base-content/80">
								{body}
							</p>
						</li>
					))}
				</ol>
			</Container>
		</section>
	);
}

// copy-lexicon-ignore: the "Under the hood" strip is written for engineers and names the stack on purpose (docs/voice-and-tone.md § Brand and product names)
const UNDER_THE_HOOD = {
	parts: [
		{
			title: "Reads receipts in two steps",
			body: "First, an AI model reads the photo and writes down each item and its price, in whole cents. Then a second, cheaper step sorts each item into a food category.",
		},
		{
			title: "Checks that the total adds up",
			body: "The items, discounts and tax must add up to the total paid, to the cent. If they don’t, you see the difference before you save.",
		},
		{
			title: "Tested on real receipts",
			body: "Every change to how receipts are read is scored against 39 real receipts from 19 stores, each checked by hand. That shows whether a change makes reading better or worse.",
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
		<section id="under-the-hood" className="py-16 sm:py-24">
			<Container>
				<SectionIntro
					title="How it’s built"
					lead="A side project, built with the care of a real product. Here’s what makes it work."
				/>
				<ul className="grid gap-6 sm:grid-cols-3 sm:gap-8">
					{UNDER_THE_HOOD.parts.map(({ title, body }) => (
						<li
							key={title}
							className="flex flex-col gap-2 border-hairline border-t pt-4"
						>
							<h3 className="font-semibold text-lg">{title}</h3>
							<p className="text-pretty text-base text-base-content/80">
								{body}
							</p>
						</li>
					))}
				</ul>
				<ul aria-label="Stack" className="mt-8 flex flex-wrap gap-2 sm:mt-10">
					{UNDER_THE_HOOD.stack.map((name) => (
						<li
							key={name}
							className="inline-flex h-6 items-center rounded-md bg-track px-2 text-base-content/80 text-sm"
						>
							{name}
						</li>
					))}
				</ul>
				<p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-base">
					<a href={REPO_URL} className="focus-ring text-link text-primary-ink">
						Read the code on GitHub
					</a>
					<a
						href={`${REPO_URL}/tree/main/bench`}
						className="focus-ring text-link text-primary-ink"
					>
						Read how it’s tested
					</a>
				</p>
			</Container>
		</section>
	);
}

function Footer() {
	return (
		<footer className="border-hairline border-t">
			<Container>
				<div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 py-6 text-base-content/70 text-sm">
					<p>Built by Shamil Khaibullov</p>
					<Link to="/privacy" className="focus-ring text-link">
						Privacy
					</Link>
				</div>
			</Container>
		</footer>
	);
}

export default function Marketing({ loaderData }: Route.ComponentProps) {
	const { signedIn, dailyScans, toast } = loaderData;
	return (
		<div className="flex min-h-screen flex-col bg-base-100">
			<FlashToast toast={toast} />
			<Header signedIn={signedIn} />
			<main className="flex flex-1 flex-col">
				<Hero signedIn={signedIn} dailyScans={dailyScans} />
				<AddReceipts />
				<UnderTheHood />
			</main>
			<Footer />
		</div>
	);
}
