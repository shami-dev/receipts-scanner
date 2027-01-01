import { type ReactNode, useRef } from "react";
import {
	ContentsAside,
	ContentsButton,
	type PolicySection,
} from "~/components/privacy/contents";
import { PackedGroceries, TapedReceipt } from "~/components/privacy/packed";
import { Barcode } from "~/components/site/barcode";
import { type Maker, MakerLogo } from "~/components/site/drawing";
import { SiteFooter } from "~/components/site/site-footer";
import { SignInLink, SiteHeader } from "~/components/site/site-header";
import { isSignedIn } from "~/lib/is-signed-in.server";

import type { Route } from "./+types/privacy";

/**
 * The privacy note. Every sentence describes what the code does today, so a
 * change to what is stored, for how long, or which service handles it changes
 * this page (and `UPDATED`) in the same PR.
 *
 * Public, and the same signed in or out but for the link in its header.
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

export async function loader({ request }: Route.LoaderArgs) {
	return { signedIn: await isSignedIn(request) };
}

type Fact = { term: string; detail: string; maker?: Maker };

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
		maker: "plain-openai",
		detail:
			"Reads the photo or file and sorts the items. It doesn’t train its models on them, and normally keeps a copy for about 30 days.",
	},
	{
		term: "Cloudinary",
		maker: "plain-cloudinary",
		detail: "Stores the photos and files.",
	},
	{
		term: "Turso",
		maker: "plain-turso",
		detail: "Stores everything else, in Ireland.",
	},
	{ term: "Vercel", maker: "plain-vercel", detail: "Runs the app." },
	{
		term: "Resend",
		maker: "plain-resend",
		detail:
			"Receives the emails you forward and sends the password reset email. It keeps a copy of both for 30 days.",
	},
];

const SECTIONS = [
	{ id: "upload", title: "Before you upload" },
	{ id: "keep", title: "What we keep" },
	{ id: "use", title: "What we use it for" },
	{ id: "see", title: "Who can see it" },
	{ id: "services", title: "Services that handle it for us" },
	{ id: "long", title: "How long we keep it" },
	{ id: "browser", title: "In your browser" },
	{ id: "rights", title: "Your rights" },
] as const satisfies readonly PolicySection[];

type SectionId = (typeof SECTIONS)[number]["id"];

function Section({ id, children }: { id: SectionId; children: ReactNode }) {
	return (
		<section id={id} tabIndex={-1}>
			<h2>{SECTIONS.find((section) => section.id === id)?.title}</h2>
			{children}
		</section>
	);
}

/** A term and what it means, one per row. */
function Facts({ rows }: { rows: Fact[] }) {
	return (
		<dl>
			{rows.map(({ term, detail, maker }) => (
				<div key={term}>
					<dt>
						{maker && <MakerLogo maker={maker} className="size-5 shrink-0" />}
						{term}
					</dt>
					<dd>{detail}</dd>
				</div>
			))}
		</dl>
	);
}

/**
 * One long receipt under the bar. What is most worth knowing is in bold, for
 * who reads nothing else.
 */
export default function Privacy({ loaderData }: Route.ComponentProps) {
	const policy = useRef<HTMLDivElement>(null);
	return (
		<div className="site bg-band">
			<SiteHeader>
				<SignInLink isSignedIn={loaderData.signedIn} />
			</SiteHeader>
			<div className="pt-4 wide:pt-6">
				<PackedGroceries />
			</div>
			<div className="policy-page">
				<ContentsAside sections={SECTIONS} policy={policy} />
				<main className="policy-out">
					<div ref={policy} className="policy">
						<h1>Privacy</h1>
						<p className="mt-2 text-pretty text-ink text-lg wide:text-xl">
							Receipts Scanner is a free side project run by Shamil Khaibullov.
							Here’s what it keeps, who else handles it and how to have it
							deleted.
						</p>
						<p className="mt-2 font-medium font-mono text-[0.9375rem] tracking-tight">
							Updated {UPDATED}
						</p>
						<ContentsButton sections={SECTIONS} />

						<Section id="upload">
							<p>
								A receipt can show more than groceries, such as a loyalty number
								or part of a card number.{" "}
								<strong>Cover or crop out anything you don’t want kept.</strong>
							</p>
							<TapedReceipt />
						</Section>

						<Section id="keep">
							<Facts rows={KEPT} />
						</Section>

						<Section id="use">
							<p>
								To read your receipts, show your spending and keep accounts
								safe. We may also compare what we read with your corrections, to
								read receipts more accurately.{" "}
								<strong>
									There are no ads and no tracking, and we don’t sell your data.
								</strong>
							</p>
							<p>
								In legal terms, we need your account and receipts to provide the
								app you signed up for. Keeping it safe and accurate is our
								legitimate interest.
							</p>
						</Section>

						<Section id="see">
							<p>
								<strong>
									Other people using the app can’t see your receipts.
								</strong>{" "}
								Shamil, who runs it, can open stored data to fix a problem. The
								web address of a photo or file is very hard to guess, but{" "}
								<strong>
									anyone who has it can open it without signing in.
								</strong>
							</p>
							<p>
								Item names as printed on receipts, with any corrections you make
								to them, and store details join a shared list that helps sort
								everyone’s receipts. If you’re the first to save an item name,
								the product you pick for it from our product list joins too.{" "}
								<strong>Other people never see who bought what.</strong>
							</p>
						</Section>

						<Section id="services">
							<Facts rows={SERVICES} />
							<p>
								Apart from the database in Ireland, these services{" "}
								<strong>may handle your data in the United States.</strong>
							</p>
						</Section>

						<Section id="long">
							<p>
								<strong>Receipts stay until you delete or discard them,</strong>{" "}
								including the ones waiting in To review. That removes the photo,
								items and prices. A deleted or discarded receipt is removed
								about a minute later, so that you can undo it. Item names, the
								first picks from our product list and store details stay, with
								no link to the receipt.
							</p>
							<p>
								<strong>
									Everything else stays until you delete your account:
								</strong>{" "}
								products you added, your own saved corrections to product names,
								the record of emails you forwarded and any file that was
								uploaded but never scanned, for example because you’d reached
								the daily limit. Records of your sign-ins go when you sign out,
								or with your account.
							</p>
							<p>
								<strong>You can delete your account at any time</strong> from
								the menu under your name, in Your account. That deletes your
								receipts, photos and everything else tied to you straight away,
								and can’t be undone. Only the shared item names, the first picks
								from our product list and store details stay, and product names
								saved before the app had its own product list. Copies held by
								the services that read receipts and handle email expire on their
								own, normally within about 30 days.
							</p>
						</Section>

						<Section id="browser">
							<p>
								<strong>We only use cookies the app needs,</strong> to keep you
								signed in and remember choices such as the theme. Files you’ve
								chosen stay in your browser until they’ve been read, or until
								you remove them, sign out or delete your account. Any left after
								7 days go the next time you open the app. Unsaved edits stay
								until you close the tab. The height you give receipt photos, and
								the position you give a store’s, are remembered until you clear
								your browser’s data.
							</p>
						</Section>

						<Section id="rights">
							<p>
								<strong>
									You can export your receipts and delete your account yourself,
								</strong>{" "}
								from the menu under your name. You can also ask us to delete it,
								to send you a copy of all your data, to correct it or to limit
								or stop how we use it. Write to{" "}
								<a href={`mailto:${CONTACT_EMAIL}`} className="pass-way">
									{CONTACT_EMAIL}
								</a>{" "}
								from the email address on your account, and you’ll get an answer
								within a month.
							</p>
							<p>
								If that doesn’t settle it, you can complain to the data
								protection authority in your country.
							</p>
						</Section>
						<Barcode count={63} className="mt-9 h-12 wide:mt-11 wide:h-14" />
					</div>
				</main>
			</div>
			<SiteFooter />
		</div>
	);
}
