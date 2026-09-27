import type { ReactNode } from "react";
import { ArrowUpIcon, CheckIcon, WarningIcon } from "~/components/icons";
import { CATEGORY_COLOR_VAR } from "~/lib/category-visuals";
import { formatCurrency, formatShareLabel } from "~/lib/format";

/**
 * The marketing hero's picture: 1. Scan your receipt → 2. Review and save it
 * → 3. See your data, drawn from `docs/design/marketing.dc.html`. At rest it
 * is the finished picture. Hovering it plays the story once, in `app.css`
 * (the `scheme-*` classes): a light laps each card's border in turn and runs
 * along the connectors between them, the review badge flips Check → Checked,
 * and the first answer's bars grow. Leaving puts it back at rest without
 * replaying, and `prefers-reduced-motion` never animates.
 *
 * From `lg` it is the mockup's fixed 776 × 512 diagram, connectors and all.
 * Below that it is a timeline down a left trunk, where the same cards stack
 * at full width. The two share every card, so they can't disagree.
 *
 * The whole thing is one image to a screen reader (`role="img"` plus a
 * sentence), since the cards are an illustration of the app, not data.
 */

const LABEL =
	"whitespace-nowrap font-medium text-base-content/80 text-sm leading-5";

const STEPS = [
	"1. Scan your receipt",
	"2. Review and save it",
	"3. See your data",
] as const;

/**
 * The light's lap of a card's border, clockwise from its top-left corner (an
 * SVG `rect` path starts there and runs right). The resting dash offset parks
 * the dash just before the path's start, so nothing shows until it runs.
 */
function BorderTrace({ radius, step }: { radius: number; step: 1 | 2 | 3 }) {
	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute -inset-px h-[calc(100%+2px)] w-[calc(100%+2px)] overflow-visible"
		>
			<rect
				x={0.5}
				y={0.5}
				rx={radius}
				pathLength={100}
				fill="none"
				strokeWidth={2}
				strokeLinecap="round"
				strokeDasharray="10 200"
				strokeDashoffset={10}
				// SVG 2 lets CSS size a `rect`: the border box less the 1px stroke inset.
				className={`scheme-light h-[calc(100%-1px)] w-[calc(100%-1px)] stroke-primary ${TRACE_CLASS[step]}`}
			/>
		</svg>
	);
}

const TRACE_CLASS = {
	1: "scheme-trace-1",
	2: "scheme-trace-2",
	3: "scheme-trace-3",
};

const RECEIPT_ITEMS: [name: string, price: string][] = [
	["LEITE MG 1L", "4,20"],
	["OVOS M 12UN", "2,89"],
	["SALMAO FILETE", "8,99"],
	["PAO TRIGO AVO", "2,49"],
	["AZEITE VIRGEM", "5,79"],
];
const CHECKED_ITEM = "SALMAO FILETE";

/** A printed receipt, as the store's till wrote it — its own language and decimal comma. */
function ReceiptFigure({ className }: { className: string }) {
	return (
		<figure
			className={`relative m-0 rounded-md border border-hairline bg-base-100 p-3 font-mono text-xs leading-5 shadow-sm ${className}`}
		>
			<p className="text-center font-semibold">LIDL</p>
			<p className="mb-2 text-center text-base-content/70">12 SET 2026</p>
			<ul className="flex flex-col border-base-content/55 border-t border-dashed pt-2">
				{RECEIPT_ITEMS.map(([name, price]) => (
					<li
						key={name}
						className={`-mx-1 flex justify-between gap-2 rounded-sm px-1 ${name === CHECKED_ITEM ? "bg-primary/14 font-medium" : ""}`}
					>
						<span className="truncate">{name}</span>
						<span>{price}</span>
					</li>
				))}
			</ul>
			<p className="pt-1 pb-2 text-base-content/70">+ 12 MORE</p>
			<p className="flex justify-between border-base-content/55 border-t border-dashed pt-2 font-semibold">
				<span>TOTAL</span>
				<span>54,30</span>
			</p>
			<BorderTrace radius={4} step={1} />
		</figure>
	);
}

/** One item at review: what was printed, what we read it as, and the badge that flips once it's checked. */
function CheckCard({ className }: { className: string }) {
	const badge =
		"col-start-1 row-start-1 inline-flex h-6 items-center gap-1 justify-self-end rounded-md px-2 font-medium text-xs";
	return (
		<div
			className={`relative flex flex-col gap-2 rounded-box border border-hairline bg-base-100 p-3 shadow-sm ${className}`}
		>
			<p className="flex justify-between font-mono text-base-content/70 text-xs leading-5">
				<span>SALMAO FILETE</span>
				<span>8,99</span>
			</p>
			<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
				<span className="font-medium text-sm leading-6">Salmon fillets</span>
				<span className="grid">
					<span
						className={`scheme-out bg-warning/12 opacity-0 text-warning ${badge}`}
					>
						<WarningIcon aria-hidden className="h-3 w-3" />
						Check
					</span>
					<span className={`scheme-pop bg-success/12 text-success ${badge}`}>
						<CheckIcon aria-hidden className="h-3 w-3" />
						Checked
					</span>
				</span>
			</div>
			<span className="inline-flex h-6 items-center self-start rounded-md bg-track px-2 text-base-content/80 text-xs">
				Fresh Seafood
			</span>
			<p className="flex items-center gap-2 border-hairline border-t pt-2 text-base-content/80 text-xs leading-5">
				<CheckIcon aria-hidden className="h-4 w-4 text-success" />
				Adds up to {formatCurrency(5_430)}
			</p>
			<BorderTrace radius={8} step={2} />
		</div>
	);
}

/** `className` must position the card (`absolute` or `relative`) — its border trace is placed against it. */
function AnswerCard({
	question,
	answer,
	className,
	children,
}: {
	question: string;
	answer: string;
	className: string;
	children: ReactNode;
}) {
	return (
		<article
			className={`flex h-38 flex-col gap-1 rounded-box border border-hairline bg-base-100 px-4 py-3 shadow-sm ${className}`}
		>
			<h3 className="font-medium text-base-content/70 text-xs leading-5">
				{question}
			</h3>
			<p className="font-semibold text-base leading-6">{answer}</p>
			<ul className="mt-auto flex flex-col gap-1 text-xs leading-5">
				{children}
			</ul>
			<BorderTrace radius={8} step={3} />
		</article>
	);
}

const CATEGORY_SHARES: [
	id: keyof typeof CATEGORY_COLOR_VAR,
	name: string,
	percent: number,
][] = [
	["MEAT_SEAFOOD", "Meat & Seafood", 27],
	["DAIRY", "Dairy & Eggs", 20],
	["PRODUCE", "Produce", 18],
];

const PRICE_RISES: [name: string, since: string, percent: number][] = [
	["Olive oil", "since April", 20],
	["Butter", "since June", 12],
	["Coffee beans", "since May", 8],
];

const STORE_PRICES: [store: string, cents: number][] = [
	["LIDL", 579],
	["PINGO DOCE", 599],
	["CONTINENTE", 619],
];

/**
 * The three answers, each handed to `place` — the diagram positions them
 * absolutely, the timeline hangs each off the trunk.
 */
function AnswerCards({
	className,
	place = (card) => card,
}: {
	className: (n: 1 | 2 | 3) => string;
	place?: (card: ReactNode, n: 1 | 2 | 3) => ReactNode;
}) {
	const [, topName, topShare] = CATEGORY_SHARES[0];
	const [cheapest, cheapestCents] = STORE_PRICES[0];
	return (
		<>
			{place(
				<AnswerCard
					question="Where does it go?"
					answer={`${topName} takes ${formatShareLabel(topShare)}`}
					className={className(1)}
				>
					{CATEGORY_SHARES.map(([id, name, percent]) => (
						<li
							key={id}
							className="grid grid-cols-[7rem_minmax(0,1fr)_2.25rem] items-center gap-2"
						>
							<span className="truncate">{name}</span>
							<span className="h-2 overflow-hidden rounded-full bg-track">
								<span
									className="scheme-grow block h-2 rounded-full"
									style={{
										width: `${(percent / topShare) * 100}%`,
										background: `var(${CATEGORY_COLOR_VAR[id]})`,
									}}
								/>
							</span>
							<span className="text-right font-mono text-base-content/70 tabular-nums">
								{formatShareLabel(percent)}
							</span>
						</li>
					))}
				</AnswerCard>,
				1,
			)}
			{place(
				<AnswerCard
					question="What’s gone up?"
					answer={`${PRICE_RISES[0][0]} is up ${PRICE_RISES[0][2]}%`}
					className={className(2)}
				>
					{PRICE_RISES.map(([name, since, percent]) => (
						<li
							key={name}
							className="grid grid-cols-[minmax(0,1fr)_auto_3rem] items-center gap-2"
						>
							<span>{name}</span>
							<span className="text-base-content/70">{since}</span>
							<span className="flex items-center justify-end gap-1 font-medium font-mono tabular-nums">
								<ArrowUpIcon aria-hidden className="h-3 w-3" />
								{percent}%
							</span>
						</li>
					))}
				</AnswerCard>,
				2,
			)}
			{place(
				<AnswerCard
					question="Where is it cheaper?"
					answer={`Olive oil is ${formatCurrency(STORE_PRICES[1][1] - cheapestCents)} less at ${cheapest}`}
					className={className(3)}
				>
					{STORE_PRICES.map(([store, cents]) => (
						<li
							key={store}
							className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 ${store === cheapest ? "font-semibold" : "text-base-content/70"}`}
						>
							<span className="flex items-center gap-2">
								{store === cheapest ? (
									<CheckIcon aria-hidden className="h-3 w-3 text-primary" />
								) : (
									<span className="w-3" />
								)}
								{store}
							</span>
							<span className="font-mono tabular-nums">
								{formatCurrency(cents)}
							</span>
						</li>
					))}
				</AnswerCard>,
				3,
			)}
		</>
	);
}

const ARIA_LABEL =
	"Scan your receipt, review and save it, then see your data: where your money goes, what’s gone up and where it’s cheaper";

/** The connectors' geometry, in the 776 × 512 diagram's own units. */
const CONNECTORS = [
	{ d: "M168 272 H216", flow: "scheme-flow-1" },
	{ d: "M424 272 C452 272 444 108 472 108", flow: "scheme-flow-2" },
	{ d: "M424 272 H472", flow: "scheme-flow-2" },
	{ d: "M424 272 C452 272 444 436 472 436", flow: "scheme-flow-2" },
];
const JOINTS: [x: number, y: number][] = [
	[168, 272],
	[216, 272],
	[424, 272],
	[472, 108],
	[472, 272],
	[472, 436],
];

function DiagramScheme() {
	return (
		<div
			role="img"
			aria-label={ARIA_LABEL}
			className="scheme relative hidden h-128 w-194 lg:block"
		>
			<svg
				aria-hidden="true"
				width="776"
				height="512"
				viewBox="0 0 776 512"
				className="absolute inset-0 overflow-visible"
			>
				{CONNECTORS.map(({ d }) => (
					<path
						key={d}
						d={d}
						fill="none"
						strokeWidth={1.5}
						className="stroke-base-content/30"
					/>
				))}
				{CONNECTORS.map(({ d, flow }) => (
					<path
						key={d}
						d={d}
						pathLength={100}
						fill="none"
						strokeWidth={3}
						strokeLinecap="round"
						strokeDasharray="18 200"
						strokeDashoffset={18}
						className={`scheme-light stroke-primary ${flow}`}
					/>
				))}
				{JOINTS.map(([cx, cy]) => (
					<circle
						key={`${cx}-${cy}`}
						cx={cx}
						cy={cy}
						r={3}
						strokeWidth={1.5}
						className="fill-base-100 stroke-base-content/45"
					/>
				))}
			</svg>
			{/* Each step's title sits 8px above its card: the first two ride on
			 * their centred card's wrapper, the third on the top answer (at 32px). */}
			<div className="absolute top-68 left-0 -translate-y-1/2">
				<p className={`absolute bottom-full mb-2 ${LABEL}`}>{STEPS[0]}</p>
				<ReceiptFigure className="w-42" />
			</div>
			<div className="absolute top-68 left-54 -translate-y-1/2">
				<p className={`absolute bottom-full mb-2 ${LABEL}`}>{STEPS[1]}</p>
				<CheckCard className="w-52" />
			</div>
			<p className={`absolute top-1 left-118 ${LABEL}`}>{STEPS[2]}</p>
			<AnswerCards
				className={(n) =>
					`absolute left-118 w-76 ${{ 1: "top-8", 2: "top-49", 3: "top-90" }[n]}`
				}
			/>
		</div>
	);
}

/** A card's tick off the trunk: a short rule and a joint, level with its middle. */
function Branch({ children }: { children: ReactNode }) {
	return (
		<div className="relative">
			<span
				aria-hidden="true"
				className="absolute top-1/2 -left-4.25 w-4.25 border-base-content/30 border-t-[1.5px]"
			/>
			<span
				aria-hidden="true"
				className="absolute top-1/2 -left-5 -mt-0.75 h-1.75 w-1.75 rounded-full border-[1.5px] border-base-content/45 bg-base-100"
			/>
			{children}
		</div>
	);
}

function TimelineScheme() {
	return (
		<div
			role="img"
			aria-label={ARIA_LABEL}
			className="scheme relative flex max-w-md flex-col gap-6 pl-6 lg:hidden"
		>
			<span
				aria-hidden="true"
				className="absolute top-7 bottom-19 left-1.5 w-[1.5px] overflow-hidden bg-base-content/30"
			>
				<span className="scheme-light scheme-drop absolute -top-10 left-0 h-10 w-[1.5px] bg-linear-to-b from-transparent via-primary to-transparent" />
			</span>
			<div className="flex flex-col gap-2">
				<p className={LABEL}>{STEPS[0]}</p>
				<Branch>
					<ReceiptFigure className="w-full" />
				</Branch>
			</div>
			<div className="flex flex-col gap-2">
				<p className={LABEL}>{STEPS[1]}</p>
				<Branch>
					<CheckCard className="w-full" />
				</Branch>
			</div>
			<div className="flex flex-col gap-2">
				<p className={LABEL}>{STEPS[2]}</p>
				<div className="flex flex-col gap-3">
					<AnswerCards
						className={() => "relative w-full"}
						place={(card, n) => <Branch key={n}>{card}</Branch>}
					/>
				</div>
			</div>
		</div>
	);
}

export function HeroScheme() {
	return (
		<>
			<DiagramScheme />
			<TimelineScheme />
		</>
	);
}
