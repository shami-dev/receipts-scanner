import { type ReactNode, useState } from "react";
import { Panel } from "~/components/ui/panel";
import { StatusBadge } from "~/components/ui/status-badge";
import { BatchFooter } from "~/components/upload/batch-footer";
import { Dropzone } from "~/components/upload/dropzone";
import { FileRow } from "~/components/upload/file-row";
import { FileThumb } from "~/components/upload/file-thumb";
import {
	QuotaChip,
	QuotaFacts,
	scansLeftLabel,
} from "~/components/upload/quota";

import type { Route } from "./+types/dev.flow-a";

/**
 * A dev-only gallery of every Flow A state, built from the shared components and
 * hard-coded props. There is no component test harness in this repo, so this is
 * the only way to review the visual work without spending OpenAI or Cloudinary
 * quota — and Flow B, the Dashboard and the Demo get somewhere to land their
 * own states later.
 *
 * `upload.tsx` is deliberately untouched in this PR: these are presentational
 * pieces only, wired to the real route in the follow-up.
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
	{ id: "results", label: "5 · Batch results" },
] as const;

type StateId = (typeof STATES)[number]["id"];

const NOTES: Record<StateId, string> = {
	landing:
		"The dropzone stays the loudest thing on the page. Unfinished reviews sit in warning tint, not error red, because they are work in progress, not damage — and the panel says outright that resuming is free. Each row shows the item count and how long ago it was left, both already known without extra work.",
	selection:
		'Pre-flight is hash-only, so every verdict is free. "Already scanned" gets neutral styling, a link to the receipt it matched, and the words "no charge" — it reads as the system saving you money. Only the file that genuinely cannot be read carries error styling. A file still being looked up says so with a spinner; the Scan button waits for it.',
	duplicates:
		"A disabled button is a dead end, so the batch footer is replaced by a panel that states the outcome, links to the three receipts the files matched, confirms the limit is untouched, and offers the only two useful next moves.",
	quota:
		'Three facts get equal weight: how much is used, when it resets in the user\'s own clock, and that this attempt cost nothing. Files stay selected and badged "On hold" so the refusal never looks like it ate the work. Nothing is promised back — quota is claimed for a whole batch or not at all, and never refunded.',
	results:
		'Successes stay clickable and lead straight into review; failures name a cause in plain words and offer the matching fix — retry for a timeout, replace for an unreadable photo. Each failure says plainly that its scan still counted and a retry spends another. The skipped row is the odd one out in the best way: its perceptual hash matched a saved receipt closely enough that it was never scanned at all — "no charge" is true here in a way it never was for a failure — and "Scan anyway" is one click away for the rare false positive, spending exactly the one scan it would have cost originally.',
};

function Frame({
	remaining = LIMIT - 3,
	children,
}: {
	remaining?: number;
	children: ReactNode;
}) {
	return (
		<div className="overflow-hidden rounded-box border border-base-300 bg-base-100">
			<div className="flex items-center gap-3 border-b border-base-300 bg-base-200 px-4 py-2.5">
				<div className="flex gap-1.5">
					<span className="h-2.5 w-2.5 rounded-full bg-base-300" />
					<span className="h-2.5 w-2.5 rounded-full bg-base-300" />
					<span className="h-2.5 w-2.5 rounded-full bg-base-300" />
				</div>
				<div className="rounded-field border border-base-300 bg-base-100 px-3 py-1 font-mono text-xs text-base-content/70">
					receipts.local/upload
				</div>
			</div>
			<div className="flex items-center justify-between border-b border-base-300 px-8 py-4">
				<div className="flex items-center gap-8">
					<span className="font-semibold tracking-tight">Receipts Scanner</span>
					<nav className="flex items-center gap-6 text-sm">
						<span className="border-b-2 border-primary pb-0.5 font-medium">
							Upload
						</span>
						<span className="text-base-content/70">Receipts</span>
						<span className="text-base-content/70">Dashboard</span>
					</nav>
				</div>
				<div className="flex items-center gap-4">
					<QuotaChip remaining={remaining} limit={LIMIT} />
					<div className="h-8 w-8 rounded-full bg-base-300" />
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
			</div>

			<Dropzone accept={ACCEPT} maxFiles={5} />

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
				<Panel
					tone="warning"
					title="Unfinished reviews · 2"
					meta="Already extracted — free to pick up"
					divided
				>
					<FileRow
						align="center"
						thumb={<FileThumb size="md" />}
						title="Continente · 14 Aug 2026 · €63.41"
						mono={false}
						detail="52 items · left off 2 days ago"
						action={
							<button type="button" className="btn btn-sm btn-outline">
								Resume
							</button>
						}
					/>
					<FileRow
						align="center"
						thumb={<FileThumb size="md" />}
						title="Lidl · 12 Aug 2026 · €21.08"
						mono={false}
						detail="19 items · left off 4 days ago"
						action={
							<button type="button" className="btn btn-sm btn-outline">
								Resume
							</button>
						}
					/>
				</Panel>

				<Panel
					tone="neutral"
					title="Last batch · 12 Aug, 21:40"
					meta="3 scanned"
					divided
					footer={
						<a className="link link-primary text-xs" href="/dashboard">
							All receipts →
						</a>
					}
				>
					{[
						"pingo-doce-2026-08-12.pdf",
						"auchan-2026-08-11.jpg",
						"continente-2026-08-10.jpg",
					].map((name) => (
						<li
							key={name}
							className="flex items-center justify-between gap-4 px-5 py-3"
						>
							<span className="min-w-0 truncate font-mono text-xs text-base-content/80">
								{name}
							</span>
							<a
								className="link link-primary shrink-0 text-xs"
								href="/dashboard"
							>
								Review →
							</a>
						</li>
					))}
				</Panel>
			</div>
		</div>
	);
}

function Selection() {
	const [choice, setChoice] = useState<"resume" | "startover" | null>(null);

	return (
		<div className="flex flex-col gap-6">
			<div className="flex flex-wrap items-end justify-between gap-6">
				<Heading
					title="5 files selected"
					sub="Checked against your library. Nothing has been scanned yet."
				/>
				<div className="flex gap-2">
					<button type="button" className="btn btn-sm btn-ghost">
						Clear all
					</button>
					<button type="button" className="btn btn-sm btn-outline">
						Add more
					</button>
				</div>
			</div>

			<ul className="divide-y divide-base-200 rounded-box border border-base-300">
				<FileRow
					thumb={<FileThumb size="lg" />}
					title="continente-2026-08-27.jpg"
					badges={<StatusBadge tone="success">Ready</StatusBadge>}
					detail="1.8 MB · JPG · new to your library"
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
							<StatusBadge tone="neutral">Already scanned</StatusBadge>
							<span className="text-xs text-base-content/70">
								excluded · no charge
							</span>
						</>
					}
					detail={
						<>
							Same file as{" "}
							<a className="link link-primary" href="/dashboard">
								Pingo Doce · 12 Aug 2026 · €41.77
							</a>{" "}
							— scanned 12 Aug, 19 items.
						</>
					}
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				/>

				<FileRow
					thumb={<FileThumb size="lg" label="PNG" />}
					title="lidl-2026-08-12.png"
					badges={<StatusBadge tone="warning">Unfinished review</StatusBadge>}
					detail="You started reviewing this on 25 Aug — 19 items extracted."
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
						{choice === "resume"
							? "Resuming — no scan spent."
							: choice === "startover"
								? "Re-extracting — 1 scan."
								: "Resume picks up where you left off — free. Start over spends 1 scan."}
					</span>
				</FileRow>

				<FileRow
					thumb={<FileThumb size="lg" label="PDF" />}
					title="auchan-2026-08-25.pdf"
					badges={<StatusBadge tone="checking">Checking</StatusBadge>}
					detail="Looking this one up in your library. Checking is free — no scan is spent until you press the button below."
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				/>

				<FileRow
					thumb={<FileThumb size="lg" />}
					title="scan-0004.tiff"
					badges={<StatusBadge tone="error">Can not scan</StatusBadge>}
					detail="TIFF isn't a format we can read. Re-save it as JPG or PDF and drop it back in."
					action={
						<button type="button" className="btn btn-xs btn-ghost opacity-60">
							Remove
						</button>
					}
				/>
			</ul>

			<BatchFooter
				state="idle"
				readyCount={choice === "startover" ? 2 : 1}
				headline={
					choice === "startover"
						? "2 of 5 files will be scanned"
						: "1 of 5 files will be scanned"
				}
				detail={
					choice === "resume"
						? "2 excluded, no charge · 1 still checking · Lidl opens as a review after this batch"
						: choice === "startover"
							? "2 excluded, no charge · 1 still checking · the old Lidl draft is discarded once the new scan finishes"
							: "2 excluded, no charge · 1 waiting on your choice · 1 still checking"
				}
			/>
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
						<div className="h-9 w-9 shrink-0 rounded-full bg-base-300" />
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

					<ul className="divide-y divide-base-200 rounded-box border border-base-300 bg-base-100">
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
						<button type="button" className="btn btn-sm btn-outline">
							Finish 2 unfinished reviews instead
						</button>
						<button type="button" className="btn btn-sm btn-ghost">
							Clear selection
						</button>
					</div>
				</div>
			</Panel>

			<ul className="divide-y divide-base-200 rounded-box border border-base-300 opacity-70">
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
						action={<StatusBadge tone="warning">On hold</StatusBadge>}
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
				title="3 of 6 receipts scanned"
				sub="One looked like a receipt already saved, so it was set aside for free. Two others didn't make it through — those scans still count against today's limit."
			/>

			<Panel
				tone="neutral"
				title="This batch · 27 Aug, 20:14"
				meta="3 scanned · 1 skipped · 2 failed · 76 items waiting for review"
				footer={
					<div className="flex flex-wrap items-center justify-between gap-6">
						<p className="text-xs text-base-content/70">
							All 5 scans counted ·{" "}
							<span className="font-mono">
								{scansLeftLabel(LIMIT - 5, LIMIT)}
							</span>
						</p>
						<a className="btn btn-sm btn-primary" href="/dashboard">
							Start reviewing · 3 receipts
						</a>
					</div>
				}
			>
				<ul className="divide-y divide-base-200">
					<FileRow
						align="center"
						thumb={<FileThumb size="md" />}
						title="continente-2026-08-27.jpg"
						badges={<StatusBadge tone="success">Scanned</StatusBadge>}
						detail="Continente · 27 Aug · €71.24 · 41 items · 3 need a look"
						action={
							<a className="btn btn-sm btn-primary" href="/dashboard">
								Review
							</a>
						}
					/>
					<FileRow
						align="center"
						thumb={<FileThumb size="md" label="PNG" />}
						title="lidl-2026-08-26.png"
						badges={<StatusBadge tone="success">Scanned</StatusBadge>}
						detail="Lidl · 26 Aug · €24.90 · 19 items"
						action={
							<a className="btn btn-sm btn-outline" href="/dashboard">
								Review
							</a>
						}
					/>
					<FileRow
						align="center"
						thumb={<FileThumb size="md" label="PDF" />}
						title="auchan-2026-08-25.pdf"
						badges={
							<>
								<StatusBadge tone="success">Scanned</StatusBadge>
								<StatusBadge tone="warning">Maybe not groceries</StatusBadge>
							</>
						}
						detail="Auchan · 25 Aug · €39.10 · 16 items · looks like mostly homeware — you can decide in review"
						action={
							<a className="btn btn-sm btn-outline" href="/dashboard">
								Review
							</a>
						}
					/>
					<FileRow
						align="center"
						dimmed
						thumb={<FileThumb size="md" label="PNG" dimmed />}
						title="froiz-2026-08-24.png"
						badges={
							<>
								<StatusBadge tone="neutral">Looks familiar</StatusBadge>
								<span className="text-xs text-base-content/70">
									skipped · no charge
								</span>
							</>
						}
						detail="FROIZ · 22 Aug · €4.09 is already in your library. Not scanned, so no scan was spent."
						action={
							<div className="flex flex-col items-end gap-1">
								<button type="button" className="btn btn-sm btn-outline">
									Scan anyway
								</button>
								<span className="text-xs text-base-content/70">
									spends 1 scan
								</span>
							</div>
						}
					/>
					<FileRow
						align="center"
						dimmed
						thumb={<FileThumb size="md" dimmed />}
						title="pingo-doce-2026-08-24.jpg"
						badges={<StatusBadge tone="error">Timed out</StatusBadge>}
						detail="Reading stopped after 120 seconds — long receipts sometimes do this. That scan still counted, so trying again spends another one."
						action={
							<button type="button" className="btn btn-sm btn-outline">
								Try again
							</button>
						}
					/>
					<FileRow
						align="center"
						dimmed
						thumb={<FileThumb size="md" label="HEIC" dimmed />}
						title="IMG_4471.HEIC"
						badges={<StatusBadge tone="error">Couldn't read it</StatusBadge>}
						detail="The photo is too blurry to pull prices from. A flatter, better-lit shot usually works — that retry spends a scan, so it's worth taking the better photo first."
						action={
							<button type="button" className="btn btn-sm btn-outline">
								Replace file
							</button>
						}
					/>
				</ul>
			</Panel>

			<Dropzone variant="compact" accept={ACCEPT} maxFiles={5} />
		</div>
	);
}

const RENDER: Record<StateId, () => ReactNode> = {
	landing: Landing,
	selection: Selection,
	duplicates: Duplicates,
	quota: Quota,
	results: Results,
};

export default function DevFlowA() {
	const [active, setActive] = useState<StateId>("landing");
	const Body = RENDER[active];

	return (
		<div
			data-theme="nord"
			className="min-h-screen bg-base-200 text-base-content"
		>
			<div className="sticky top-0 z-30 border-b border-base-300 bg-base-100">
				<div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-3">
					<div className="flex flex-col leading-tight">
						<span className="text-sm font-semibold">
							Flow A — Capture &amp; Extract
						</span>
						<span className="font-mono text-xs text-base-content/70">
							dev gallery · not shipped
						</span>
					</div>
					<div
						role="tablist"
						className="tabs tabs-box tabs-sm grow bg-base-200"
					>
						{STATES.map((s) => (
							<button
								type="button"
								key={s.id}
								role="tab"
								aria-selected={active === s.id}
								className={`tab${active === s.id ? " tab-active font-medium" : ""}`}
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

				<aside className="flex gap-4 rounded-box border border-base-300 bg-base-100 px-5 py-4">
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
