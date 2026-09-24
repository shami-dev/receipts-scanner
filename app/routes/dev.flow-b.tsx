import { type ReactNode, useState } from "react";
import { DatePlausibilityCue } from "~/components/review/date-plausibility-cue";
import { DiscardDialog } from "~/components/review/discard-dialog";
import { NonFoodReceiptCue } from "~/components/review/non-food-cue";
import { NonPurchaseCue } from "~/components/review/non-purchase-cue";
import { ReconciliationCue } from "~/components/review/reconciliation-cue";
import {
	type LinesSum,
	ReviewDetailsPanel,
} from "~/components/review/review-details-panel";
import { ReviewDuplicateNotice } from "~/components/review/review-duplicate-notice";
import { ReviewItemRow } from "~/components/review/review-item-row";
import { ReviewPreview } from "~/components/review/review-preview";
import { ReviewQueueStrip } from "~/components/review/review-queue-strip";
import { ReviewSaveBar } from "~/components/review/review-save-bar";
import { ReviewSmallScreenNote } from "~/components/review/review-small-screen-note";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { formatCurrency } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { subcategoryIdFor } from "~/lib/receipt-taxonomy";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
} from "~/lib/review-date-plausibility";
import { reconcileDraft } from "~/lib/review-reconciliation";

import type { Route } from "./+types/dev.flow-b";

/**
 * A dev-only gallery of the Flow B (`/to-review/receipt`) screen, built from the
 * `app/components/review/` set and hard-coded extractions. There is no component
 * test harness in this repo, so this is the only way to review the visual work
 * without seeding a pending row and spending an OpenAI scan.
 *
 * The live route (`to-review.receipt.tsx`) renders the same components with real
 * data. The queue strip, discard dialog and small-screen note each land here as
 * their own state in a later PR.
 */
export async function loader(_: Route.LoaderArgs) {
	if (!import.meta.env.DEV) {
		throw new Response("Not Found", { status: 404 });
	}
	return null;
}

const STATES = [
	{ id: "review", label: "1 · Review a receipt" },
	{ id: "non-food", label: "2 · Non-food lines" },
	{ id: "reconcile", label: "3 · Lines don't add up" },
	{ id: "saving", label: "4 · Saving" },
	{ id: "discard", label: "5 · Discard dialog" },
	{ id: "batch", label: "6 · To review progress" },
	{ id: "small-screen", label: "7 · Small screen" },
	{ id: "duplicate", label: "8 · Possible duplicate" },
	{ id: "implausible-date", label: "9 · Date looks wrong" },
	{ id: "non-purchase", label: "10 · Not a purchase" },
] as const;

type StateId = (typeof STATES)[number]["id"];

const NOTES: Record<StateId, string> = {
	review:
		"Model output is presented as a proposal, not a fact: every field is an editable input, so correcting a misread price is a single click. Each line is a row in a divided list rather than a card, which is what makes 40 lines scannable — every field the app ships stays on it, including product type. A subcategory outside the vocabulary gets a small info-toned 'New subcategory' badge beside the item name in the collapsed summary, not buried in the field it's about, plus an 'I reviewed.' checkbox by the field itself — checking it clears the badge and turns the row's status green without changing any data, unchecking brings it back; nothing about it blocks saving or forces the row open.",
	"non-food":
		"This app tracks food and drink only. Pass 2 marks a non-food line (cleaning products, toiletries, homeware…); each flagged line gets a 'Not food' badge beside the item name in the collapsed summary, plus the same 'I reviewed.' checkbox the proposed-subcategory case uses, full width below the fields — advice, never a save gate, and never an editable Food/Non-food choice. Removing a line is a separate 'Remove item' link, level with Subcategory, available on every line whether it's flagged or not — it swaps to a yes/no in place rather than deleting on the first click, and is a choice of its own rather than one paired with keeping it. A line kept anyway stays in the receipt total but is left out of every food insight.",
	reconcile:
		"The flow's one red Gap. The shared `total` oracle already runs on every extraction; here it is re-run live over the edited draft, so the cue tracks corrections as they are made rather than showing a stale snapshot. It states the gap in plain money — never the oracle's raw-cents developer message — and offers the two moves that resolve it: add the line that was missed, or dismiss it as already correct. It never blocks the save. The Total paid field and the lines-sum box carry the warning ring; no single item row does, because the oracle compares a sum to a total and cannot know which line is wrong.",
	saving:
		"Both save controls disable together and show the same spinner, so there is no moment where one looks live while the other is busy. Saving always advances to the next receipt waiting in the To review list.",
	batch:
		'The queue strip answers the only two questions a low-patience user has here: how much is left, and whether stopping loses anything. It counts the To review list, not the upload the receipt came from — a review is finished by leaving the queue, so the receipts before this one are not "done", just other receipts still waiting, which is why there is no done / to-go split or progress bar. The copy says outright that the rest wait in the To review list, so Skip for now is a safe move; it moves to the next receipt in To review order, wrapping to the first. Skip confirms first only when the draft has unsaved edits. No time estimate and no Previous: one would be fiction, the other needs a rule for what saving means after navigating backwards.',
	"small-screen":
		"An advisory, not a stop. The review form was deliberately made to work at 375px — the items table was removed for exactly this reason — so refusing to render it would throw away shipped, verified work. Instead the note states the constraint, offers the link, and gets out of the way; it is dismissible and CSS-gated (sm:hidden at the call site) rather than driven by a JS viewport check, so it costs nothing on the server. Shown here unconditionally so the state is reviewable at desktop width.",
	discard:
		'The one destructive action in the flow, and the only place the product deliberately slows down. It names what disappears, shows the receipt so you can be sure it\'s the right one, and is honest that the scan isn\'t refunded — which matches the standing no-refunds decision. The acknowledgement checkbox keeps "Discard permanently" disabled until it\'s ticked, and "Keep it for later" is a full third option, because the most common intent behind a Discard click is uncertainty, not deletion.',
	duplicate:
		'The byte-hash check upstream only catches the identical file being re-uploaded. This catches the same purchase arriving as a different file — the receipt re-photographed, re-cropped, or re-encoded (a HEIC shared as a JPEG) — by matching a saved receipt on shop, total, currency and a date within a few days. Advisory, never a block: "Save anyway" goes straight through and "Not a duplicate" just dismisses it. The loader shows this on load; the action re-checks the edited draft and holds the save once more if it still matches and the user hasn\'t acknowledged.',
	"implausible-date":
		'Nothing else in the pipeline checks whether a date makes sense — the extraction schema only enforces its shape, so a misread year like this one (0309 instead of 2026) sailed straight through to review with no signal at all until now. No "fix it" button in either tier, because nothing here can guess the right date; only the user reading the photo can. Shown here in its red tier: a year outside 2000…now is a misread rather than a judgement call, the save is refused server-side, and offering a dismiss button would only walk the user into a failed Save — so the copy names the range instead. Type a year like 2019 into the Date field to see the amber tier, where the date merely looks wrong and "Leave it, this is right" waves it through. Either way the field re-checks live and the cue clears the moment the date looks plausible again.',
	"non-purchase":
		"Pass 2 judges whether a scan is a purchase receipt at all, or a coupon / loyalty slip / marketing insert printed on the same paper. The clear case — not a purchase and nothing paid — is refused at upload and never reaches this screen. What lands here is the model's unaided suspicion about a receipt that does have a total, where a wrong call would otherwise be an unrecoverable loss: so it offers a way out (Discard) and a way past (Keep it), and never blocks Save. Same footing as the duplicate notice.",
};

const GROCERY_FIXTURE: ExtractedReceipt = {
	store: {
		name: "Continente Bom Dia",
		address: "R. de Santa Catarina 108, Porto",
	},
	receipt: {
		transactionDate: "2026-08-27T12:00:00",
		// 474 + 283 + 399 + 189 — the lines reconcile against the total.
		totalPaidCents: 1345,
		currency: "EUR",
		items: [
			{
				rawName: "Leite Meio-Gordo 1L",
				quantity: 6,
				unit: "pieces",
				unitPriceCents: 79,
				grossPriceCents: 474,
				discountCents: 0,
				totalPriceCents: 474,
				taxClass: "B",
				taxRatePercent: 6,
				category: "DAIRY",
				subcategory: "Milk",
				productType: "Milk",
				pantryRelevant: true,
			},
			{
				rawName: "Maçã Royal Gala",
				quantity: 1.42,
				unit: "kg",
				unitPriceCents: 199,
				grossPriceCents: 283,
				discountCents: 0,
				totalPriceCents: 283,
				taxClass: "B",
				taxRatePercent: 6,
				category: "PRODUCE",
				subcategory: "Fruit",
				productType: "Apples",
				pantryRelevant: true,
			},
			{
				rawName: "Chouriço de Carne Extra",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 399,
				grossPriceCents: 399,
				discountCents: 0,
				totalPriceCents: 399,
				taxClass: "B",
				taxRatePercent: 6,
				category: "MEAT_SEAFOOD",
				subcategory: "Cured Sausage",
				productType: "Chorizo",
				pantryRelevant: true,
			},
			{
				rawName: "Iogurte Grego Natural 4x",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 189,
				grossPriceCents: 189,
				discountCents: 0,
				totalPriceCents: 189,
				taxClass: "B",
				taxRatePercent: 6,
				category: "DAIRY",
				subcategory: "Yogurt",
				productType: "Greek Yogurt",
				pantryRelevant: true,
			},
		],
	},
};

/**
 * Fixture for the Product type combobox's suggestion list, keyed by
 * subcategory id (`subcategoryIdFor`) — mirrors the shape
 * `listProductTypeNamesBySubcategory` returns from the real loader. Seeded
 * for `GROCERY_FIXTURE`'s Milk line so this gallery demonstrates both the
 * populated case (Milk) and the empty-state case (every other line).
 */
const KNOWN_PRODUCT_TYPES: Record<string, string[]> = {
	[subcategoryIdFor("DAIRY", "Milk")]: ["Milk", "Whole Milk", "Skimmed Milk"],
};

/** A grocery run that also picked up a couple of non-food items. Pass 2 marks
 *  them `pantryRelevant: false`; the review screen rolls that up and cues each
 *  line for removal. This app tracks food only. */
const NON_FOOD_FIXTURE: ExtractedReceipt = {
	store: {
		name: "Pingo Doce Saldanha",
		address: "Av. da República 45, Lisboa",
	},
	receipt: {
		transactionDate: "2026-08-27T12:00:00",
		totalPaidCents: 1290,
		currency: "EUR",
		items: [
			{
				rawName: "Leite Meio-Gordo 1L",
				quantity: 4,
				unit: "pieces",
				unitPriceCents: 79,
				grossPriceCents: 316,
				discountCents: 0,
				totalPriceCents: 316,
				taxClass: "B",
				taxRatePercent: 6,
				category: "DAIRY",
				subcategory: "Milk",
				productType: "Milk",
				pantryRelevant: true,
			},
			{
				rawName: "Banana Madeira kg",
				quantity: 0.94,
				unit: "kg",
				unitPriceCents: 129,
				grossPriceCents: 121,
				discountCents: 0,
				totalPriceCents: 121,
				taxClass: "B",
				taxRatePercent: 6,
				category: "PRODUCE",
				subcategory: "Fruit",
				productType: "Bananas",
				pantryRelevant: true,
			},
			{
				rawName: "Detergente Loiça Limão",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 219,
				grossPriceCents: 219,
				discountCents: 0,
				totalPriceCents: 219,
				taxClass: "A",
				taxRatePercent: 23,
				category: "OTHER",
				subcategory: "Uncategorized",
				productType: "Washing-up liquid",
				pantryRelevant: false,
			},
			{
				rawName: "Pasta Dentes Menta",
				quantity: 2,
				unit: "pieces",
				unitPriceCents: 317,
				grossPriceCents: 634,
				discountCents: 0,
				totalPriceCents: 634,
				taxClass: "A",
				taxRatePercent: 23,
				category: "OTHER",
				subcategory: "Uncategorized",
				productType: "Toothpaste",
				pantryRelevant: false,
			},
		],
	},
};

/** Same receipt as `GROCERY_FIXTURE`, but with a garbled year — the actual
 *  shape of the bug that prompted this cue (MERCADONA · 13,28 € read
 *  correctly, the date came back "0309-03-26" instead of "2026-09-03"). */
const IMPLAUSIBLE_DATE_FIXTURE: ExtractedReceipt = {
	...GROCERY_FIXTURE,
	receipt: {
		...GROCERY_FIXTURE.receipt,
		transactionDate: "0309-08-27T12:00:00",
	},
};

/** Same receipt as `GROCERY_FIXTURE` — a real total that reconciles — but Pass 2
 *  flagged it as maybe not a purchase. The corroborated case (nothing paid) is
 *  refused at ingest, so the only shape that reaches this screen is this one. */
const NON_PURCHASE_FIXTURE: ExtractedReceipt = {
	...GROCERY_FIXTURE,
	receipt: { ...GROCERY_FIXTURE.receipt, isPurchase: false },
};

/**
 * The lines total 13,45 € but the receipt was for 16,55 € — the `total`
 * reconciliation oracle fails and the cue appears. A missing line is the usual
 * cause, which is why the cue's primary action adds one.
 */
const RECONCILE_FIXTURE: ExtractedReceipt = {
	store: {
		name: "Pingo Doce Saldanha",
		address: "Av. da República 45, Lisboa",
	},
	receipt: {
		transactionDate: "2026-08-27T12:00:00",
		totalPaidCents: 1655,
		currency: "EUR",
		items: [
			{
				rawName: "Leite Meio-Gordo 1L",
				quantity: 6,
				unit: "pieces",
				unitPriceCents: 79,
				grossPriceCents: 474,
				discountCents: 0,
				totalPriceCents: 474,
				taxClass: "B",
				taxRatePercent: 6,
				category: "DAIRY",
				subcategory: "Milk",
				productType: "Milk",
				pantryRelevant: true,
			},
			{
				rawName: "Maçã Royal Gala",
				quantity: 1.42,
				unit: "kg",
				unitPriceCents: 199,
				grossPriceCents: 283,
				discountCents: 0,
				totalPriceCents: 283,
				taxClass: "B",
				taxRatePercent: 6,
				category: "PRODUCE",
				subcategory: "Fruit",
				productType: "Apples",
				pantryRelevant: true,
			},
			{
				rawName: "Chouriço de Carne Extra",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 399,
				grossPriceCents: 399,
				discountCents: 0,
				totalPriceCents: 399,
				taxClass: "B",
				taxRatePercent: 6,
				category: "MEAT_SEAFOOD",
				subcategory: "Cured Sausage",
				productType: "Chorizo",
				pantryRelevant: true,
			},
			{
				rawName: "Água 1,5L",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 189,
				grossPriceCents: 189,
				discountCents: 0,
				totalPriceCents: 189,
				taxClass: "B",
				taxRatePercent: 6,
				category: "BEVERAGES",
				subcategory: "Water",
				productType: "Still water",
				pantryRelevant: true,
			},
		],
	},
};

function Frame({ children }: { children: ReactNode }) {
	return (
		<div className="overflow-hidden rounded-box border border-hairline bg-base-100">
			<div className="flex items-center gap-3 border-b border-hairline bg-wash px-4 py-2.5">
				<div className="flex gap-1.5">
					<span className="h-2.5 w-2.5 rounded-full bg-track" />
					<span className="h-2.5 w-2.5 rounded-full bg-track" />
					<span className="h-2.5 w-2.5 rounded-full bg-track" />
				</div>
				<div className="truncate rounded-field border border-hairline bg-base-100 px-3 py-1 font-mono text-xs text-base-content/70">
					receipts.local/to-review/receipt?token=a3e91d
				</div>
			</div>
			<div className="flex items-center justify-between border-b border-hairline px-8 py-4">
				<span className="font-semibold tracking-tight">Receipts Scanner</span>
				<div className="flex items-center gap-4">
					<span className="font-mono text-xs text-base-content/70">
						43 of 50 scans left today
					</span>
					<div className="h-8 w-8 rounded-full bg-track" />
				</div>
			</div>
			<div className="px-8 py-8">{children}</div>
		</div>
	);
}

export default function DevFlowB() {
	const [active, setActive] = useState<StateId>("review");
	const groceryDraft = useReceiptDraft(GROCERY_FIXTURE);
	const nonFoodDraft = useReceiptDraft(NON_FOOD_FIXTURE);
	const reconcileDraftState = useReceiptDraft(RECONCILE_FIXTURE);
	const implausibleDateDraft = useReceiptDraft(IMPLAUSIBLE_DATE_FIXTURE);
	const nonPurchaseDraft = useReceiptDraft(NON_PURCHASE_FIXTURE);
	const [dismissedGapKey, setDismissedGapKey] = useState<string | null>(null);
	const [dismissedImplausibleDate, setDismissedImplausibleDate] = useState<
		string | null
	>(null);
	const [dismissedNonPurchase, setDismissedNonPurchase] = useState(false);

	const isSaving = active === "saving";
	const saveLabel =
		active === "duplicate" ? "Save anyway" : "Save · next receipt";
	const { draft, actions } =
		active === "non-food"
			? nonFoodDraft
			: active === "reconcile"
				? reconcileDraftState
				: active === "implausible-date"
					? implausibleDateDraft
					: active === "non-purchase"
						? nonPurchaseDraft
						: groceryDraft;

	const flaggedItemCount = draft.items.filter(
		(entry) => entry.item.pantryRelevant === false,
	).length;
	const allNonFood =
		flaggedItemCount > 0 && flaggedItemCount === draft.items.length;

	// The real shared `total` oracle, re-run live over the active draft — the
	// same call the route makes.
	const reconciliation = reconcileDraft(draft);
	// Keyed on the gap plus the item ids (never reused), same as the route —
	// see `to-review.receipt.tsx`.
	const gapKey = `${reconciliation.gapCents}:${draft.items.map((entry) => entry.id).join(",")}`;
	const showCue =
		active === "reconcile" &&
		!reconciliation.matches &&
		gapKey !== dismissedGapKey;

	const datePlausibility = checkTransactionDatePlausibility(
		draft.transactionDate,
	);
	const yearCheck = checkTransactionYear(draft.transactionDate);
	const showDateCue =
		active === "implausible-date" &&
		!datePlausibility.plausible &&
		(!yearCheck.inRange || draft.transactionDate !== dismissedImplausibleDate);

	const showNonPurchaseCue =
		active === "non-purchase" &&
		NON_PURCHASE_FIXTURE.receipt.isPurchase === false &&
		!dismissedNonPurchase;

	// Same "still open" logic as the live route (sketch 5).
	const openCheckIds = [
		showNonPurchaseCue && "non-purchase-cue",
		showDateCue && "date-plausibility-cue",
		showCue && "reconciliation-cue",
	].filter((id): id is string => typeof id === "string");
	function handleJumpToCheck() {
		const target = document.getElementById(openCheckIds[0]);
		target?.scrollIntoView({ behavior: "smooth", block: "center" });
		target?.focus({ preventScroll: true });
	}

	const gapLabel = formatCurrency(
		Math.abs(reconciliation.gapCents),
		draft.currency,
	);
	const linesSum: LinesSum = {
		text: formatCurrency(reconciliation.linesTotalCents, draft.currency),
		badge: reconciliation.matches
			? { label: "Matches", tone: "success" }
			: showCue
				? {
						label: `${gapLabel} ${reconciliation.gapCents > 0 ? "short" : "over"}`,
						tone: "warning",
					}
				: null,
	};

	function handleAddMissingLine() {
		actions.addItem();
		requestAnimationFrame(() => {
			document
				.getElementById("add-item")
				?.scrollIntoView({ behavior: "smooth", block: "center" });
		});
	}

	const noop = () => undefined;

	return (
		<div className="min-h-screen bg-wash text-base-content">
			<div className="sticky top-0 z-30 border-b border-hairline bg-base-100">
				<div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-3">
					<div className="flex flex-col leading-tight">
						<span className="text-sm font-semibold">
							Flow B — Review &amp; Confirm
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
				<Frame>
					<div className="flex flex-col gap-6">
						{active === "small-screen" && (
							<ReviewSmallScreenNote
								itemCount={draft.items.length}
								expiresAt={new Date("2026-09-26T12:00:00")}
							/>
						)}

						{active === "batch" && (
							<ReviewQueueStrip position={2} total={5} onSkip={noop} />
						)}

						<div className="flex flex-col gap-2">
							<h1 className="text-2xl font-semibold tracking-tight">
								Review this receipt
							</h1>
						</div>

						{active === "duplicate" && (
							<ReviewDuplicateNotice
								store="Continente Bom Dia"
								transactionDate={new Date("2026-08-25T00:00:00Z")}
								totalPaidCents={1345}
								currency="EUR"
							/>
						)}

						{showNonPurchaseCue && (
							<NonPurchaseCue
								onDiscard={noop}
								onLeaveAsIs={() => setDismissedNonPurchase(true)}
							/>
						)}

						{allNonFood && (
							<NonFoodReceiptCue onDiscard={noop} onKeepReviewing={noop} />
						)}

						<div className="grid items-start gap-7 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
							<div className="lg:sticky lg:top-4">
								<ReviewPreview
									previewUrl={null}
									filename="continente-2026-08-27.jpg"
								/>
							</div>

							<div className="flex min-w-0 flex-col gap-6">
								<ReviewDetailsPanel
									store={draft.store}
									transactionDate={draft.transactionDate}
									currency={draft.currency}
									totalPaidInput={draft.totalPaidInput}
									itemCount={draft.items.length}
									linesSum={linesSum}
									totalPaidWarning={showCue}
									cue={
										showCue ? (
											<ReconciliationCue
												linesTotalCents={reconciliation.linesTotalCents}
												totalPaidCents={draft.totalPaidCents}
												excludedCents={draft.excludedCents}
												currency={draft.currency}
												onAddLine={handleAddMissingLine}
												onLeaveAsIs={() => setDismissedGapKey(gapKey)}
											/>
										) : undefined
									}
									dateCue={
										showDateCue ? (
											<DatePlausibilityCue
												transactionDate={draft.transactionDate}
												yearCheck={yearCheck}
												onLeaveAsIs={() =>
													setDismissedImplausibleDate(draft.transactionDate)
												}
											/>
										) : undefined
									}
									onStoreChange={actions.setStoreField}
									onTransactionDateChange={actions.setTransactionDate}
									onTotalPaidChange={actions.setTotalPaidInput}
									onTotalPaidBlur={actions.commitTotalPaidInput}
								/>

								<section className="rounded-box border border-hairline">
									<header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-hairline px-5 py-3.5">
										<h3 className="text-sm font-medium">
											Items · {draft.items.length}
										</h3>
									</header>
									<ul className="divide-y divide-hairline-soft">
										{draft.items.map((entry, index) => (
											<ReviewItemRow
												key={entry.id}
												entry={entry}
												index={index}
												canRemove={draft.items.length > 1}
												knownSubcategories={{}}
												knownProductTypes={KNOWN_PRODUCT_TYPES}
												onFieldChange={actions.setItemField}
												onQuantityChange={actions.setItemQuantityInput}
												onQuantityBlur={actions.commitItemQuantityInput}
												onPriceChange={actions.setItemPriceInput}
												onPriceBlur={actions.commitItemPriceInput}
												onRemove={actions.removeItem}
												collapsible
												currency={draft.currency}
											/>
										))}
									</ul>
									<div className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline px-5 py-4">
										<p className="text-sm text-base-content/70">
											Scan missed an item?{" "}
											<button
												id="add-item"
												type="button"
												className="text-link focus-ring font-medium"
												onClick={actions.addItem}
											>
												Add item
											</button>
										</p>
									</div>
								</section>

								<ReviewSaveBar
									headline={
										isSaving ? (
											"Saving…"
										) : openCheckIds.length > 0 ? (
											<>
												{openCheckIds.length}{" "}
												{openCheckIds.length === 1 ? "check" : "checks"} still
												open ·{" "}
												<button
													type="button"
													className="text-link focus-ring"
													onClick={handleJumpToCheck}
												>
													Jump to{" "}
													{openCheckIds.length === 1 ? "it" : "the first"} ↑
												</button>
											</>
										) : undefined
									}
									saveLabel={saveLabel}
									saveLabelShort="Save"
									isSaving={isSaving}
									onDiscard={noop}
									onLater={noop}
								/>
							</div>
						</div>
					</div>
				</Frame>

				<DiscardDialog
					open={active === "discard"}
					storeName={groceryDraft.draft.store.name}
					transactionDate={groceryDraft.draft.transactionDate}
					totalPaidCents={groceryDraft.draft.totalPaidCents}
					currency={groceryDraft.draft.currency}
					itemCount={groceryDraft.draft.items.length}
					createdAt={new Date("2026-08-27T20:14:00")}
					previewUrl={null}
					onCancel={() => setActive("review")}
					onKeepForLater={() => setActive("review")}
					onConfirm={() => setActive("review")}
					isSaving={false}
				/>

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
