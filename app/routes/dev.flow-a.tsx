import { type ReactNode, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Panel } from "~/components/ui/panel";
import { BatchFooter } from "~/components/upload/batch-footer";
import { Dropzone } from "~/components/upload/dropzone";
import { FileRow } from "~/components/upload/file-row";
import { FileThumb } from "~/components/upload/file-thumb";
import { QuotaFacts, scansLeftLabel } from "~/components/upload/quota";

// The only tabs in the app are the galleries' own, so app.css leaves them out.
import "daisyui/components/tab.css";
import type { Route } from "./+types/dev.flow-a";

/**
 * A dev-only gallery of every Flow A state, built from the shared components and
 * hard-coded props. There is no component test harness in this repo, so this is
 * the only way to review the visual work without spending OpenAI or Cloudinary
 * quota — and Flow B, the Dashboard and the Demo get somewhere to land their
 * own states later.
 *
 * The live route (`upload.tsx`) renders the same components with real data.
 */
export async function loader(_: Route.LoaderArgs) {
	if (!import.meta.env.DEV) {
		throw new Response("Not Found", { status: 404 });
	}
	return null;
}

const LIMIT = 50;

const STATES = [
	{ id: "landing", label: "1 · Landing" },
	{ id: "selection", label: "2 · Mid-selection" },
	{ id: "duplicates", label: "3 · All duplicates" },
	{ id: "quota", label: "4 · Quota exhausted" },
	{ id: "results", label: "5 · Partial failure" },
	{ id: "badges", label: "6 · Badge tones" },
] as const;

type StateId = (typeof STATES)[number]["id"];

const NOTES: Record<StateId, string> = {
	landing:
		"The dropzone stays the loudest thing on the page, and nothing competes with it: scanned receipts waiting for review live in the To review list, so all this page says about them is one muted line linking there.",
	selection:
		'Pre-flight is hash-only, so every verdict is free. "Ready to scan" is blue, not green — green is kept for "Saved", so a file nothing has happened to yet never looks done. "Already saved" gets neutral styling and the words "no charge" — it reads as the system saving you money. A file already scanned and waiting for review says "Already in To review" in the same amber the To review list uses. The rows and the Scan footer are one panel, so there is one card and one primary button.',
	duplicates:
		"A disabled button is a dead end, so the batch footer is replaced by a panel that states the outcome, links to the three receipts the files matched, confirms the limit is untouched, and offers the only two useful next moves.",
	quota:
		'Three facts get equal weight: how much is used, when it resets in the user\'s own clock, and that this attempt cost nothing. Files stay selected and badged "On hold" so the refusal never looks like it ate the work. Nothing is promised back — quota is claimed for a whole batch or not at all, and never refunded.',
	results:
		"Only the failures stay on this page, because only they need a file picked again. Each names a cause in plain words and offers the matching fix — retry for a timeout, replace for an unreadable photo — and says plainly that its scan still counted. What did scan went to the To review list, and a toast says so. A failure you have decided not to act on takes Remove; Dismiss all clears the panel.",
	badges:
		'Every stage a receipt passes through has its own colour, so "not done yet" never reads as "done". Green appears only once a receipt is saved.',
};

function Frame({
	remaining = LIMIT - 3,
	children,
}: {
	remaining?: number;
	children: ReactNode;
}) {
	return (
		<div className="overflow-hidden rounded-box border border-hairline bg-base-100">
			<div className="flex items-center gap-3 border-b border-hairline bg-wash px-4 py-2.5">
				<div className="flex gap-1.5">
					<span className="h-2.5 w-2.5 rounded-full bg-track" />
					<span className="h-2.5 w-2.5 rounded-full bg-track" />
					<span className="h-2.5 w-2.5 rounded-full bg-track" />
				</div>
				<div className="rounded-field border border-hairline bg-base-100 px-3 py-1 font-mono text-xs text-base-content/70">
					receipts.local/upload
				</div>
			</div>
			<div className="flex items-center justify-between border-b border-hairline px-8 py-4">
				<div className="flex items-center gap-8">
					<span className="font-semibold tracking-tight">Receipts Scanner</span>
					<nav className="flex items-center gap-6 text-sm">
						<span className="border-b-2 border-primary pb-0.5 font-medium">
							Upload
						</span>
						<span className="whitespace-nowrap text-base-content/70">
							To review (2)
						</span>
						<span className="text-base-content/70">Receipts</span>
						<span className="text-base-content/70">Dashboard</span>
					</nav>
				</div>
				<div className="flex items-center gap-4">
					<span className="font-mono text-xs">
						{scansLeftLabel(remaining, LIMIT)}
					</span>
					<div className="h-8 w-8 rounded-full bg-track" />
				</div>
			</div>
			<div className="px-8 py-8">{children}</div>
		</div>
	);
}

function Heading({ title, sub }: { title: string; sub: string }) {
	return (
		<div>
			<h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
			<p className="mt-1 text-sm text-base-content/70">{sub}</p>
		</div>
	);
}

const ACCEPT = "image/jpeg,image/png,image/heic,application/pdf";

function Landing() {
	return (
		<div className="flex flex-col gap-8">
			<div>
				<h1 className="text-2xl font-semibold tracking-tight">
					Upload receipts
				</h1>
				<p className="mt-1 max-w-xl text-sm text-base-content/70">
					Up to 5 files at a time. Each one gets checked against your library
					before anything is scanned.
				</p>
				<a
					className="link link-hover mt-2 inline-block text-sm text-base-content/70"
					href="/to-review"
				>
					2 receipts waiting in To review →
				</a>
			</div>

			<Dropzone accept={ACCEPT} maxFiles={5} />
		</div>
	);
}

function Selection() {
	const [choice, setChoice] = useState<"resume" | "startover" | null>(null);

	return (
		<div className="flex flex-col gap-6">
			<Heading
				title="Upload receipts"
				sub="Checked against your library. Nothing has been scanned yet."
			/>

			<Dropzone variant="compact" accept={ACCEPT} maxFiles={5} isFull />

			<Panel
				title="Ready to scan"
				meta="5 files"
				divided
				footer={
					<BatchFooter
						state="idle"
						readyCount={choice === "startover" ? 2 : 1}
						headline={
							choice === "startover"
								? "2 of 5 files will be scanned"
								: "1 of 5 files will be scanned"
						}
						detail={
							choice === "startover"
								? "1 already saved, excluded · 1 still checking"
								: "1 already saved, excluded · 1 waiting on your choice · 1 still checking"
						}
					/>
				}
			>
				<FileRow
					thumb={<FileThumb size="lg" />}
					title="continente-2026-08-27.jpg"
					badges={<Badge tone="info">Ready to scan</Badge>}
					detail="1.8 MB · new to your library"
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				/>

				<FileRow
					dimmed
					thumb={<FileThumb size="lg" label="PDF" dimmed />}
					title="pingo-doce-2026-08-12.pdf"
					badges={
						<>
							<Badge tone="neutral">Already saved</Badge>
							<span className="text-xs text-base-content/70">
								excluded · no charge
							</span>
						</>
					}
					detail="Pingo Doce · 12 Aug · €41.77"
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				/>

				<FileRow
					align="start"
					thumb={<FileThumb size="lg" label="PNG" />}
					title="lidl-2026-08-12.png"
					badges={
						choice === "startover" ? (
							<Badge tone="info">Will scan again</Badge>
						) : (
							<Badge tone="warning">Already in To review</Badge>
						)
					}
					detail="Scanned earlier and waiting for your review."
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				>
					<button
						type="button"
						className={`btn btn-xs ${choice === "resume" ? "btn-primary" : "btn-outline"}`}
						onClick={() => setChoice((c) => (c === "resume" ? null : "resume"))}
					>
						Resume review
					</button>
					<button
						type="button"
						className={`btn btn-xs ${choice === "startover" ? "btn-primary" : "btn-outline"}`}
						onClick={() =>
							setChoice((c) => (c === "startover" ? null : "startover"))
						}
					>
						Start over
					</button>
					<span className="text-xs text-base-content/70">
						{choice === "startover"
							? "Re-extracting — 1 scan."
							: "Resume picks up where you left off — free. Start over spends 1 scan."}
					</span>
				</FileRow>

				<FileRow
					thumb={<FileThumb size="lg" label="PDF" />}
					title="auchan-2026-08-25.pdf"
					badges={
						<Badge
							tone="neutral"
							icon={<span className="loading loading-spinner loading-xs" />}
						>
							Checking…
						</Badge>
					}
					detail="Checking against your library — free, no scan spent."
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				/>

				<FileRow
					thumb={<FileThumb size="lg" />}
					title="scan-0004.tiff"
					badges={<Badge tone="danger">Can&apos;t scan</Badge>}
					detail="TIFF isn't a format we can read. Re-save it as JPG or PDF and drop it back in."
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				/>
			</Panel>
		</div>
	);
}

function Duplicates() {
	return (
		<div className="flex flex-col gap-6">
			<Heading
				title="3 files selected"
				sub="Checked against your library. Nothing has been scanned."
			/>

			<Panel tone="muted" className="px-6 py-6">
				<div className="flex flex-col gap-4">
					<div className="flex items-start gap-4">
						<div className="h-9 w-9 shrink-0 rounded-full bg-track" />
						<div className="grow">
							<h2 className="text-lg font-semibold tracking-tight">
								Nothing to scan here
							</h2>
							<p className="mt-1 max-w-2xl text-sm text-base-content/75">
								All 3 files are already in your library, so there's nothing left
								to extract. No scans were used and your daily limit is
								untouched.
							</p>
						</div>
					</div>

					<ul className="divide-y divide-hairline-soft rounded-box border border-hairline bg-base-100">
						{[
							["continente-2026-08-14.jpg", "Continente · 14 Aug · €63.41 →"],
							["pingo-doce-2026-08-12.pdf", "Pingo Doce · 12 Aug · €41.77 →"],
							["auchan-2026-08-11.jpg", "Auchan · 11 Aug · €18.92 →"],
						].map(([name, receipt]) => (
							<FileRow
								key={name}
								compact
								dimmed
								thumb={<FileThumb size="sm" dimmed />}
								title={name}
								action={
									<a
										className="link link-primary shrink-0 text-xs"
										href="/dashboard"
									>
										{receipt}
									</a>
								}
							/>
						))}
					</ul>

					<div className="flex flex-wrap items-center gap-3">
						<button type="button" className="btn btn-primary btn-sm">
							Choose different files
						</button>
						<button type="button" className="btn btn-sm btn-outline">
							Open these 3 receipts
						</button>
						<button type="button" className="btn btn-sm btn-ghost">
							Clear selection
						</button>
					</div>
				</div>
			</Panel>

			<Dropzone variant="compact" accept={ACCEPT} maxFiles={5} />
		</div>
	);
}

function Quota() {
	return (
		<div className="flex flex-col gap-6">
			<Heading
				title="4 files selected"
				sub="Still here, still selected. Nothing left your computer."
			/>

			<Panel tone="warning" className="px-6 py-6">
				<div className="flex flex-col gap-5">
					<div>
						<h2 className="text-lg font-semibold tracking-tight">
							Daily limit reached — nothing was spent
						</h2>
						<p className="mt-1.5 max-w-2xl text-sm text-base-content/80">
							You've used all {LIMIT} scans for today. The batch was refused
							before any file was uploaded, so all 4 files are untouched and no
							scan was charged.
						</p>
					</div>

					<QuotaFacts
						used={LIMIT}
						limit={LIMIT}
						resetLabel="00:00 Lisbon · in 6h 12m"
						resetSub={`That's ${LIMIT} fresh scans, tonight at midnight.`}
						chargedSub="Quota is claimed for a whole batch or not at all."
					/>

					<div className="flex flex-wrap items-center gap-3">
						<button type="button" className="btn btn-primary btn-sm">
							Keep these files selected
						</button>
						<a className="btn btn-sm btn-outline" href="/to-review">
							Review 2 receipts in To review instead
						</a>
						<button type="button" className="btn btn-sm btn-ghost">
							Clear selection
						</button>
					</div>
				</div>
			</Panel>

			<ul className="divide-y divide-hairline-soft rounded-box border border-hairline opacity-70">
				{[
					"continente-2026-08-27.jpg",
					"lidl-2026-08-26.png",
					"auchan-2026-08-25.pdf",
					"pingo-doce-2026-08-24.jpg",
				].map((name) => (
					<FileRow
						key={name}
						compact
						thumb={<FileThumb size="sm" />}
						title={name}
						action={<Badge tone="warning">On hold</Badge>}
					/>
				))}
			</ul>
		</div>
	);
}

function Results() {
	return (
		<div className="flex flex-col gap-6">
			<Heading
				title="Upload receipts"
				sub="Up to 5 files at a time. Each one gets checked against your library before anything is scanned."
			/>

			<Panel
				tone="neutral"
				title="Couldn't scan · 2"
				meta={
					<button
						type="button"
						className="link link-hover text-xs text-base-content/70"
					>
						Dismiss all
					</button>
				}
				divided
				footer={
					<p className="text-xs text-base-content/70">
						Failed scans still count towards today&apos;s limit ·{" "}
						<span className="font-mono">
							{scansLeftLabel(LIMIT - 5, LIMIT)}
						</span>
					</p>
				}
			>
				<FileRow
					align="center"
					dimmed
					thumb={<FileThumb size="md" dimmed />}
					title="pingo-doce-2026-08-24.jpg"
					badges={<Badge tone="danger">Didn&apos;t go through</Badge>}
					detail="Reading this receipt took too long. Please try it on its own. That scan still counted, so trying again spends another."
					action={
						<div className="flex flex-wrap items-center justify-end gap-2">
							<button type="button" className="btn btn-sm btn-outline">
								Try again
							</button>
							<button type="button" className="btn btn-xs btn-ghost">
								Remove
							</button>
						</div>
					}
				/>
				<FileRow
					align="center"
					dimmed
					thumb={<FileThumb size="md" label="HEIC" dimmed />}
					title="IMG_4471.HEIC"
					badges={<Badge tone="danger">Not a receipt</Badge>}
					detail="This doesn't look like a purchase receipt. Try a photo of the receipt itself."
					action={
						<div className="flex flex-wrap items-center justify-end gap-2">
							<button type="button" className="btn btn-sm btn-outline">
								Replace file
							</button>
							<button type="button" className="btn btn-xs btn-ghost">
								Remove
							</button>
						</div>
					}
				/>
			</Panel>

			<Dropzone variant="compact" accept={ACCEPT} maxFiles={5} />

			<div role="alert" className="alert alert-soft w-fit">
				<span>
					3 scanned —{" "}
					<a className="link" href="/to-review">
						review in To review
					</a>
				</span>
			</div>
		</div>
	);
}

/** Every `Badge` tone, in the order a receipt passes through them. */
function Badges() {
	const rows: { where: string; badge: ReactNode }[] = [
		{
			where: "/upload · pre-flight running",
			badge: (
				<Badge
					tone="neutral"
					icon={<span className="loading loading-spinner loading-xs" />}
				>
					Checking…
				</Badge>
			),
		},
		{
			where: "/upload · new file",
			badge: <Badge tone="info">Ready to scan</Badge>,
		},
		{
			where: "/upload · review already waiting",
			badge: <Badge tone="warning">Already in To review</Badge>,
		},
		{
			where: "/upload · already saved",
			badge: <Badge tone="neutral">Already saved</Badge>,
		},
		{
			where: "/upload · scan failed",
			badge: <Badge tone="danger">Couldn&apos;t scan</Badge>,
		},
		{
			where: "/to-review · awaiting review",
			badge: <Badge tone="warning">Needs review</Badge>,
		},
		{
			where: "saved",
			badge: <Badge tone="success">Saved</Badge>,
		},
	];
	return (
		<Panel title="Status badges" divided>
			{rows.map((row) => (
				<li
					key={row.where}
					className="flex items-center justify-between gap-4 px-5 py-3"
				>
					<span className="font-mono text-xs text-base-content/70">
						{row.where}
					</span>
					{row.badge}
				</li>
			))}
		</Panel>
	);
}

const RENDER: Record<StateId, () => ReactNode> = {
	landing: Landing,
	selection: Selection,
	duplicates: Duplicates,
	quota: Quota,
	results: Results,
	badges: Badges,
};

export default function DevFlowA() {
	const [active, setActive] = useState<StateId>("landing");
	const Body = RENDER[active];

	return (
		<div className="min-h-screen bg-wash text-base-content">
			<div className="sticky top-0 z-30 border-b border-hairline bg-base-100">
				<div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-3">
					<div className="flex flex-col leading-tight">
						<span className="text-sm font-semibold">
							Flow A — Capture &amp; Extract
						</span>
						<span className="font-mono text-xs text-base-content/70">
							dev gallery · not shipped
						</span>
					</div>
					<div role="tablist" className="tabs tabs-box tabs-sm grow bg-wash">
						{STATES.map((s) => (
							<button
								type="button"
								key={s.id}
								role="tab"
								aria-selected={active === s.id}
								className={`tab ${active === s.id ? "tab-active font-medium" : ""}`}
								onClick={() => setActive(s.id)}
							>
								{s.label}
							</button>
						))}
					</div>
				</div>
			</div>

			<div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-8">
				<Frame remaining={active === "quota" ? 0 : LIMIT - 3}>
					<Body />
				</Frame>

				<aside className="flex gap-4 rounded-box border border-hairline bg-base-100 px-5 py-4">
					<span className="shrink-0 pt-0.5 font-mono text-xs uppercase tracking-widest text-base-content/70">
						Design note
					</span>
					<p className="max-w-4xl text-sm text-base-content/80">
						{NOTES[active]}
					</p>
				</aside>
			</div>
		</div>
	);
}
