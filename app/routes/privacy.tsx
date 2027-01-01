import type { ReactNode } from "react";
import { Link } from "react-router";

/**
 * The privacy note. Every sentence describes what the code does today, so a
 * change to what is stored, for how long, or which service handles it changes
 * this page (and `UPDATED`) in the same PR.
 *
 * Public and static: it reads the same signed in or out, so there is no loader.
 */

const UPDATED = "1 January 2027";
const CONTACT_EMAIL = "shamil@shamil.dev";

export function meta() {
	return [
		{ title: "Privacy · Receipts Scanner" },
		{
			name: "description",
			content:
				"What Receipts Scanner keeps, who else handles it and how to have it deleted.",
		},
	];
}

type Fact = { term: string; detail: string };

const KEPT: Fact[] = [
	{
		term: "Your account",
		detail:
			"Your name, your email address and a scrambled form of your password, never the password itself.",
	},
	{
		term: "Your receipts",
		detail:
			"The photo or file, what we read from it (such as the store, date, items and prices) and the corrections you make.",
	},
	{
		term: "Products you add",
		detail:
			"The names of products our list doesn’t have. No other account is offered them.",
	},
	{
		term: "Emails you forward",
		detail:
			"The sender’s address, the subject and the receipts attached. If there’s no attachment we can read, also the start of the message, until you dismiss it.",
	},
	{
		term: "Your sign-ins",
		detail: "The IP address and browser you sign in with.",
	},
];

// copy-lexicon-ignore: people have a right to know who receives their data, so this page names the services (docs/voice-and-tone.md § Brand and product names)
const SERVICES: Fact[] = [
	{
		term: "OpenAI",
		detail:
			"Reads the photo or file and sorts the items. It doesn’t train its models on them, and normally keeps a copy for about 30 days.",
	},
	{ term: "Cloudinary", detail: "Stores the photos and files." },
	{ term: "Turso", detail: "Stores everything else, in Ireland." },
	{ term: "Vercel", detail: "Runs the app." },
	{
		term: "Resend",
		detail:
			"Receives the emails you forward and sends the password reset email. It keeps a copy of both for 30 days.",
	},
];

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-3">
			<h2 className="font-semibold text-xl">{title}</h2>
			{children}
		</section>
	);
}

/** A term and what it means, one per row. */
function Facts({ rows }: { rows: Fact[] }) {
	return (
		<dl className="flex flex-col gap-3">
			{rows.map(({ term, detail }) => (
				<div key={term}>
					<dt className="font-medium">{term}</dt>
					<dd className="text-pretty text-base-content/80">{detail}</dd>
				</div>
			))}
		</dl>
	);
}

function Text({ children }: { children: ReactNode }) {
	return <p className="text-pretty text-base-content/80">{children}</p>;
}

export default function Privacy() {
	return (
		<div className="min-h-screen bg-base-100">
			<header className="border-hairline border-b">
				<nav
					aria-label="Main"
					className="mx-auto flex h-14 w-full max-w-7xl items-center px-4 sm:px-8"
				>
					<Link
						to="/"
						className="focus-ring whitespace-nowrap rounded-field font-semibold text-base tracking-[-0.01em]"
					>
						Receipts Scanner
					</Link>
				</nav>
			</header>

			<main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-12 text-base sm:py-16">
				<div className="flex flex-col gap-3">
					<h1 className="font-semibold text-3xl tracking-[-0.02em]">Privacy</h1>
					<Text>
						Receipts Scanner is a free side project run by Shamil Khaibullov.
						Here’s what it keeps, who else handles it and how to have it
						deleted.
					</Text>
					<p className="text-base-content/70 text-sm">Updated {UPDATED}</p>
				</div>

				<Section title="Before you upload">
					<Text>
						A receipt can show more than groceries, such as a loyalty number or
						part of a card number. Cover or crop out anything you don’t want
						kept.
					</Text>
				</Section>

				<Section title="What we keep">
					<Facts rows={KEPT} />
				</Section>

				<Section title="What we use it for">
					<Text>
						To read your receipts, show your spending and keep accounts safe. We
						may also compare what we read with your corrections, to read
						receipts more accurately. There are no ads and no tracking, and we
						don’t sell your data.
					</Text>
					<Text>
						In legal terms, we need your account and receipts to provide the app
						you signed up for. Keeping it safe and accurate is our legitimate
						interest.
					</Text>
				</Section>

				<Section title="Who can see it">
					<Text>
						Other people using the app can’t see your receipts. Shamil, who runs
						it, can open stored data to fix a problem. The web address of a
						photo or file is very hard to guess, but anyone who has it can open
						it without signing in.
					</Text>
					<Text>
						Item names as printed on receipts, with any corrections you make to
						them, and store details join a shared list that helps sort
						everyone’s receipts. Other people never see who bought what.
					</Text>
				</Section>

				<Section title="Services that handle it for us">
					<Facts rows={SERVICES} />
					<Text>
						Apart from the database in Ireland, these services may handle your
						data in the United States.
					</Text>
				</Section>

				<Section title="How long we keep it">
					<Text>
						Receipts stay until you delete or discard them, including the ones
						waiting in To review. That removes the photo, items and prices. A
						deleted or discarded receipt is removed about a minute later, so
						that you can undo it. Item names and store details stay, with no
						link to the receipt.
					</Text>
					<Text>
						Everything else stays until you delete your account: sign-in
						records, products you added, saved corrections to product names, the
						record of emails you forwarded and any file that was uploaded but
						never scanned.
					</Text>
					<Text>
						You can delete your account at any time from the menu under your
						name. That deletes your receipts, photos and everything else tied to
						you straight away, and can’t be undone. Only the shared item names
						and store details stay, and product names saved before the app had
						its own product list. Copies held by the services that read receipts
						and handle email expire on their own, normally within about 30 days.
					</Text>
				</Section>

				<Section title="In your browser">
					<Text>
						We only use cookies the app needs, to keep you signed in and
						remember choices such as the theme. Files you’ve chosen but not
						scanned stay in your browser until you scan them, remove them, sign
						out or delete your account. Unsaved edits stay until you close the
						tab.
					</Text>
				</Section>

				<Section title="Your rights">
					<Text>
						You can export your receipts and delete your account yourself, from
						the menu under your name. You can also ask us to delete it, to send
						you a copy of all your data, to correct it or to limit or stop how
						we use it. Write to{" "}
						<a
							href={`mailto:${CONTACT_EMAIL}`}
							className="focus-ring text-link text-primary-ink"
						>
							{CONTACT_EMAIL}
						</a>{" "}
						from the email address on your account, and you’ll get an answer
						within a month.
					</Text>
					<Text>
						If that doesn’t settle it, you can complain to the data protection
						authority in your country.
					</Text>
				</Section>
			</main>
		</div>
	);
}
