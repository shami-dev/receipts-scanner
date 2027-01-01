import { data, Link } from "react-router";
import { FoodPicture } from "~/components/food-picture";
import { Answers } from "~/components/marketing/answers";
import { Scanner } from "~/components/marketing/scanner";
import { Barcode } from "~/components/site/barcode";
import { type Maker, MakerLogo, SceneDrawing } from "~/components/site/drawing";
import { SiteFooter } from "~/components/site/site-footer";
import { SignInLink, SiteHeader } from "~/components/site/site-header";
import { FlashToast } from "~/components/ui/flash-toast";
import { readFlash } from "~/lib/flash.server";
import { isSignedIn } from "~/lib/is-signed-in.server";
import { DAILY_LIMITS } from "~/lib/rate-limit.server";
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
 * Public, so no `requireUserMiddleware`: a session only swaps Sign in and
 * Create account for the dashboard, and leaves the demo out. The
 * scan allowance comes from the limiter itself, so the page can't promise a
 * number the app doesn't keep. The one flash that lands here is a deleted
 * account's.
 */
export async function loader({ request }: Route.LoaderArgs) {
	const [signedIn, { toast, headers }] = await Promise.all([
		isSignedIn(request),
		readFlash(request),
	]);
	return data(
		{
			signedIn,
			dailyScans: DAILY_LIMITS.receipt_upload,
			toast,
		},
		{ headers },
	);
}

const REPO_URL = "https://github.com/shami-dev/receipts-scanner";

const MAIN_BUTTON =
	"btn-primary focus-ring h-13 rounded-key px-6 font-semibold text-[1.0625rem]";

function Intro({
	signedIn,
	dailyScans,
}: {
	signedIn: boolean;
	dailyScans: number;
}) {
	return (
		<section className="home-intro">
			<div className="home-pitch">
				<h1>See what your groceries cost, and what to change</h1>
				<div>
					<p className="home-lead">
						It reads every item on your receipts, so you see your spending down
						to the product.
					</p>
					<div className="flex flex-col gap-1 wide:flex-row wide:gap-3">
						<MainButton signedIn={signedIn} />
						{!signedIn && (
							// A full page load, never prefetched: the GET sets the demo cookie.
							<Link
								to="/demo"
								reloadDocument
								prefetch="none"
								className="focus-ring flex min-h-12 items-center justify-center rounded-key px-2 font-semibold text-[1.0625rem] text-ink underline decoration-[1.5px] underline-offset-4 hover:decoration-[3px]"
							>
								Try the demo
							</Link>
						)}
					</div>
					<p className="mt-1 text-balance text-center text-[0.9375rem] leading-5 wide:mt-2 wide:text-left">
						{`Free, up to ${dailyScans} scans a day.`}
						{!signedIn && " The demo needs no account."}
					</p>
				</div>
			</div>
			<Scanner />
			<Answers />
		</section>
	);
}

function MainButton({
	signedIn,
	className = "",
}: {
	signedIn: boolean;
	className?: string;
}) {
	return (
		<Link
			to={signedIn ? "/dashboard" : "/register"}
			className={`btn ${MAIN_BUTTON} ${className}`}
		>
			{signedIn ? "Open dashboard" : "Create account"}
		</Link>
	);
}

const WAYS_IN = [
	{
		scene: "photo",
		title: "Take a photo",
		body: "For paper receipts. Add several at once.",
	},
	{
		scene: "pdf",
		title: "Choose a PDF",
		body: "For receipts in a store’s app or email. It’s read the same way as a photo.",
	},
	{
		scene: "post",
		title: "Forward the email",
		body: "You get your own receipts address. There’s nothing to download.",
	},
] as const;

function AddReceipts() {
	return (
		<section id="add-receipts" className="home-part">
			<h2>Three ways to add a receipt</h2>
			<p className="home-lead">You check each one before it counts.</p>
			<div className="home-ways">
				{WAYS_IN.map(({ scene, title, body }) => (
					<article key={scene} data-scene={scene}>
						<h3>{title}</h3>
						<p>{body}</p>
						<SceneDrawing name={scene} />
					</article>
				))}
			</div>
		</section>
	);
}

// copy-lexicon-ignore: the shelf is for engineers and names the stack on purpose (docs/voice-and-tone.md § Brand and product names)
const INGREDIENTS: readonly { maker: Maker; name: string }[] = [
	{ maker: "reactrouter", name: "React Router 8" },
	{ maker: "typescript", name: "TypeScript" },
	{ maker: "turso", name: "Turso" },
	{ maker: "drizzle", name: "Drizzle" },
	{ maker: "betterauth", name: "Better Auth" },
	{ maker: "tailwind", name: "Tailwind CSS" },
	{ maker: "daisyui", name: "daisyUI" },
	{ maker: "vercel", name: "Vercel" },
];

const OUT_LINK =
	"focus-ring inline-flex min-h-11 items-center gap-2 rounded-key font-semibold text-primary-ink underline underline-offset-[3px]";

function HowItsBuilt() {
	return (
		<section className="home-part bg-card">
			<h2>How it’s built</h2>
			<p className="home-lead">
				A side project, built with the care of a real product.
			</p>
			<div className="home-facts">
				<article data-fact="tested">
					<div>
						<h3>Tested on 39 real receipts from 19 stores</h3>
						<p>
							Each one was checked by hand. Every change to how receipts are
							read is scored against them.
						</p>
						<a
							href={`${REPO_URL}/tree/main/bench`}
							className={`-mb-2 mt-1 ${OUT_LINK}`}
						>
							Read how it’s tested
						</a>
					</div>
					<SceneDrawing name="wall" />
				</article>
				<article data-fact="steps">
					<div>
						<h3>Reads in two steps</h3>
						<p>
							An AI model writes down each item and its price. A second, cheaper
							step sorts the items into food categories.
						</p>
					</div>
					<div aria-hidden className="home-steps">
						<p>
							SALMAO FIL
							<b>8,99</b>
						</p>
						<svg aria-hidden="true" viewBox="0 0 24 24" className="size-7">
							<path
								d="M4 12h15M13 5.5l6.5 6.5-6.5 6.5"
								fill="none"
								stroke="currentColor"
								strokeWidth="2.6"
								strokeLinecap="round"
								strokeLinejoin="round"
							/>
						</svg>
						<div>
							<FoodPicture name="salmon" />
							<span>Meat and fish</span>
						</div>
					</div>
				</article>
				<article data-fact="sum">
					<div>
						<h3>Checks that the total adds up</h3>
						<p>
							Items, discounts and tax must match the total paid, to the cent.
							If they don’t, you see the difference before you save.
						</p>
					</div>
					<SceneDrawing name="scales" />
				</article>
			</div>
			<div className="mt-9 flex items-center justify-between gap-3 desk:mt-16">
				<h3>Ingredients</h3>
				<a href={REPO_URL} className={OUT_LINK}>
					<MakerLogo maker="github" className="size-6" />
					Read the code
				</a>
			</div>
			<ul className="home-shelf">
				{INGREDIENTS.map(({ maker, name }) => (
					<li key={maker}>
						<MakerLogo maker={maker} />
						<span>{name}</span>
					</li>
				))}
			</ul>
		</section>
	);
}

/** The bill for the app itself, on a street of stores. */
function Bill({
	signedIn,
	dailyScans,
}: {
	signedIn: boolean;
	dailyScans: number;
}) {
	return (
		<section className="home-last">
			<SceneDrawing name="street" className="home-street" />
			<FoodPicture name="hen" className="home-hen" />
			<FoodPicture name="cow" className="home-cow" />
			<div className="home-bill">
				<div>
					<h2>
						<span className="printed block text-[3.75rem] leading-16 tracking-[-0.08em]">
							€0<b>.</b>00
						</span>
						<span className="block font-medium text-lg">
							Receipts Scanner is free
						</span>
					</h2>
					<div aria-hidden className="paper-rule my-4" />
					<dl>
						<div>
							<dt>{`${dailyScans} scans a day`}</dt>
							<dd>0.00</dd>
						</div>
						<div>
							<dt>Ads</dt>
							<dd>none</dd>
						</div>
						<div>
							<dt>Tracking</dt>
							<dd>none</dd>
						</div>
					</dl>
					<MainButton signedIn={signedIn} className="btn-block mt-5 mb-5" />
					<Barcode count={56} className="h-13" />
				</div>
			</div>
		</section>
	);
}

export default function Marketing({ loaderData }: Route.ComponentProps) {
	const { signedIn, dailyScans, toast } = loaderData;
	return (
		<div className="site home">
			<FlashToast toast={toast} />
			<SiteHeader>
				<SignInLink isSignedIn={signedIn} />
			</SiteHeader>
			<main className="flex-1">
				<Intro signedIn={signedIn} dailyScans={dailyScans} />
				<AddReceipts />
				<HowItsBuilt />
				<Bill signedIn={signedIn} dailyScans={dailyScans} />
			</main>
			<SiteFooter />
		</div>
	);
}
