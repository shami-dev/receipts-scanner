import { type ReactNode, useId, useState } from "react";
import {
	DatePlausibilityCue,
	SwappedDateCue,
} from "~/components/review/date-plausibility-cue";
import { DiscardDialog } from "~/components/review/discard-dialog";
import { NonFoodReceiptCue } from "~/components/review/non-food-cue";
import { NonPurchaseCue } from "~/components/review/non-purchase-cue";
import { ReviewDetailsPanel } from "~/components/review/review-details-panel";
import { ReviewDuplicateNotice } from "~/components/review/review-duplicate-notice";
import { ReviewItemsPanel } from "~/components/review/review-items-panel";
import { ReviewPreview } from "~/components/review/review-preview";
import { ReviewSaveBar } from "~/components/review/review-save-bar";
import { UnsavedChangesDialog } from "~/components/review/unsaved-changes-dialog";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import type { ExtractedReceipt } from "~/lib/openai.server";
import type { AddedNames } from "~/lib/product-filing";
import { describeUnfinished } from "~/lib/receipt-draft-validation";
import { subcategoryIdFor } from "~/lib/receipt-taxonomy";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	onSameDay,
	seedWithDateSwap,
	summaryDateStatus,
} from "~/lib/review-date-plausibility";
import { reconcileDraft, totalsStatus } from "~/lib/review-reconciliation";

// The only tabs in the app are the galleries' own, so app.css leaves them out.
import "daisyui/components/tab.css";
import type { Route } from "./+types/dev.flow-b";

/**
 * A dev-only gallery of the Flow B (`/to-review/receipt`) screen, built from the
 * `app/components/review/` set and hard-coded extractions. There is no component
 * test harness in this repo, so this is the only way to review the visual work
 * without seeding a pending row and spending an OpenAI scan.
 *
 * The live route (`to-review.receipt.tsx`) renders the same components with real
 * data.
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
	{ id: "batch", label: "6 · More waiting" },
	{ id: "duplicate", label: "7 · Possible duplicate" },
	{ id: "implausible-date", label: "8 · Date looks wrong" },
	{ id: "non-purchase", label: "9 · Not a purchase" },
	{ id: "unsaved", label: "10 · Unsaved changes" },
	{ id: "swapped-date", label: "11 · Day and year swapped" },
	{ id: "deposits", label: "12 · Deposits" },
	{ id: "card-balance", label: "13 · Paid with card balance" },
	{ id: "products", label: "14 · Which product" },
] as const;

type StateId = (typeof STATES)[number]["id"];

const NOTES: Record<StateId, string> = {
	review:
		"Model output is presented as a proposal, not a fact: every field is an editable input, so correcting a misread price is a single click. Each line is a row in a divided list rather than a card, which is what makes 40 lines scannable. What an item is takes one field, Product: its category comes with it and is shown under the name. Focus opens the list on what the item could be, typing searches every product in English, Portuguese and Spanish, and only a pick changes the item. State 14 has the items the scan couldn't settle.",
	"non-food":
		"This app tracks food and drink only. Pass 2 marks a non-food line (cleaning products, toiletries, homeware…); each flagged line gets a 'Not food' badge beside the item name in the collapsed summary, plus an 'I reviewed' checkbox full width below the fields — advice, never a save gate, and never an editable Food/Non-food choice. Removing a line is a separate 'Remove item' link, at the foot of the fields, available on every line whether it's flagged or not — it swaps to a yes/no in place rather than deleting on the first click, and is a choice of its own rather than one paired with keeping it. A line kept anyway stays in the receipt total but is left out of every food insight.",
	reconcile:
		'The flow\'s one amber gap. The shared `total` oracle already runs on every extraction; here it is re-run live over the edited draft, so the check tracks corrections as they are made rather than showing a stale snapshot. It sits at the foot of the Items panel like the bottom of a receipt — Items, anything removed this sitting, then Total paid with the verdict badge — so the sums sit right under the lines they add up. Two moves resolve it: add the line that was missed, or tick "It\'s correct" — a checkbox like the item rows\' "I reviewed", and like theirs a toggle, so unticking brings the warning back. It never blocks the save. The Total paid field carries the warning ring; no single item row does, because the oracle compares a sum to a total and cannot know which line is wrong.',
	saving:
		"Every button in the bar disables together and the save in flight shows the spinner, so there is no moment where one looks live while another is busy.",
	batch:
		'Other receipts are waiting in To review. Scanning a second receipt is not a decision to review a batch, so nothing here assumes one: there is no queue counter, and Save always ends the review — back to the To review list while others wait there, to the dashboard once it is empty. "Save and next" is the opt-in to keep going, shown only while another receipt is waiting; it is the same save, then the next receipt in To review order. Review later leaves this one where it is.',
	discard:
		"The one destructive action in the flow. It names what disappears and shows the receipt so you can be sure it's the right one, kept deliberately short — a title, one sentence, the receipt line, and Cancel or Discard.",
	duplicate:
		"The byte-hash check upstream only catches the identical file being re-uploaded. This catches the same purchase arriving as a different file — the receipt re-photographed, re-cropped, or re-encoded (a HEIC shared as a JPEG) — by matching a saved receipt on shop, total, currency and a date within a few days. Advisory, never a block, and never a shortcut past the review: it offers the same Discard / Keep reviewing pair as the other discard cues, with no save of its own — Keep reviewing just dismisses it, and the page's plain Save is the acknowledgement. The loader shows this on load; the action re-checks the edited draft and holds the save once more if it still matches and the user hasn't acknowledged.",
	"implausible-date":
		'Nothing else in the pipeline checks whether a date makes sense — the extraction schema only enforces its shape, so a misread year like this one (0309 instead of 2026) sailed straight through to review with no signal at all until now. No "fix it" button in either tier here, because nothing can guess the right date; only the user reading the photo can (state 11 shows the one case with a guess to offer). Shown here in its red tier: a year outside 2000…now is a misread rather than a judgement call, the save is refused server-side, and offering a dismiss button would only walk the user into a failed Save — so the copy names the range instead. Type a year like 2019 into the Date field to see the amber tier, where the date merely looks wrong and "It\'s correct" waves it through. Either way the field re-checks live and the cue clears the moment the date looks plausible again.',
	"non-purchase":
		"Pass 2 judges whether a scan is a purchase receipt at all, or a coupon / loyalty slip / marketing insert printed on the same paper. The clear case — not a purchase and nothing paid — is refused at upload and never reaches this screen. What lands here is the model's unaided suspicion about a receipt that does have a total, where a wrong call would otherwise be an unrecoverable loss: so it offers a way out (Discard) and a way past (Keep it), and never blocks Save. Same footing as the duplicate notice.",
	"swapped-date":
		'The date the model read is more than a year old, but swapping its year and day gives a date in the last 60 days — what happens when a yy-mm-dd receipt is read as dd-mm-yy (or the other way round, which lands in the future). v2 of the extraction prompt reasons from the receipt\'s country to avoid it; this is the net under that. That swapped reading is nearly always the printed date, so the form starts on it: the amber cue names the date as read and the one now in the field, and the usual click is "It\'s correct". "Use" puts the read date back (and counts as answering the cue that date would raise); the photo is still the judge. Editing the field to another day clears the cue too.',
	deposits:
		"A bottle/can deposit is neither food nor spend on a product, and a refund voucher is a negative price no item row can hold. So deposit lines never become items: ingest folds them into one signed amount on the receipt, and the Items footer shows it as its own Deposits row between Discounts and Total paid — here +€0.20, for €0.30 charged and €0.10 returned, so the sums still add up. The amount is one editable field beside Total paid (blank for none; a minus sign for a refund). Category and product spend never see it; the dashboard's headline total is still what was paid.",
	"card-balance":
		"A Continente receipt paid with store-card balance: 'Desconto Cartao Utilizado 0,99' took the whole 0,99 subtotal, so TOTAL A PAGAR is 0,00. The scan read the card balance as a −€0.99 receipt discount, the 0,44 POUPANCA (a shelf-tag saving the till never took off: water 0,89 + deposit 0,10 = SUBTOTAL 0,99) as a discount on the water, and the total as €0.00. Receipt discount appears in Details only on receipts where the scan read one, so it can be cleared; Remove discount under the water's Item total puts the line back at €0.89. With Total paid set to 0.99, the footer adds up.",
	products:
		"What the scan can leave open, one item each. The hake is a guess it wasn't sure of: it asks 'Which one is it?' with one-tap picks, keeps its best guess and doesn't hold Save. The black garlic isn't on the list, so it needs a product: tap the suggestion to add it, or the closest listed one. The next item says nothing at all, so only its Product field can help. The finger limes are a product this account added itself, which is the one kind that has a Category to choose; moving it says it moves on every receipt. The header counts what is left to look at and goes through it, and the save bar says what Save is waiting for.",
	unsaved:
		"Guards a nav link and Back/Forward when the draft has diverged from what's stored — a `useBlocker` behind this same confirm shell, not a `window.confirm`. On review, Review later is a plain link to To review, so it lands here too. Save and Discard never trip it: both submit to the page's own URL, so the blocker sees no location change and never fires. On review the question is keep-or-not: Keep changes parks the receipt on its To review row and goes where the navigation was heading, Don't keep lets it through and the edits are gone (the receipt stays — so not Discard, which removes it), and the corner close button, Escape or the backdrop stay put. Editing a saved receipt has nowhere to park them, so there it asks only Leave or Keep editing. Tab close or reload gets only the browser's own prompt — there's no client-side navigation there to intercept.",
};

const GROCERY_FIXTURE: ExtractedReceipt = {
	store: {
		name: "Continente Bom Dia",
		address: "R. de Santa Catarina 108, Porto",
	},
	receipt: {
		transactionDate: "2026-08-27T12:00:00",
		// 474 + 283 + 399 + 189 + 0 — the lines reconcile against the total.
		// The yoghurt is two-for-one and the bread free, so the footer shows
		// Items €16.54 and Discounts −€3.09 above the same €13.45.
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
				subcategory: "Milk & Cream",
				productType: "Semi-skimmed milk",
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
				subcategory: "Fresh Fruit",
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
				subcategory: "Cured & Smoked Meat",
				productType: "Chorizo",
				pantryRelevant: true,
			},
			{
				rawName: "Iogurte Grego Natural 4x",
				quantity: 2,
				unit: "pieces",
				unitPriceCents: 189,
				grossPriceCents: 378,
				discountCents: 189,
				totalPriceCents: 189,
				taxClass: "B",
				taxRatePercent: 6,
				category: "DAIRY",
				subcategory: "Yogurt",
				productType: "Greek yogurt",
				pantryRelevant: true,
			},
			{
				rawName: "Pão de Forma OFERTA",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 120,
				grossPriceCents: 120,
				discountCents: 120,
				totalPriceCents: 0,
				taxClass: "B",
				taxRatePercent: 6,
				category: "BAKERY",
				subcategory: "Bread & Rolls",
				productType: "Sliced bread",
				pantryRelevant: true,
			},
		],
	},
};

/**
 * The products an account has added, keyed by subcategory id, as
 * `listAddedProductNames` gives them to the real pages.
 */
const ADDED_PRODUCTS: AddedNames = {
	[subcategoryIdFor("PRODUCE", "Fresh Fruit")]: ["Finger limes"],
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
				subcategory: "Milk & Cream",
				productType: "Semi-skimmed milk",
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
				subcategory: "Fresh Fruit",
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
				subcategory: "Not Food",
				productType: "Cleaning products",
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
				subcategory: "Not Food",
				productType: "Toiletries",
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

/**
 * A receipt from 20 days ago, read with its two-digit year and day the wrong
 * way round: 20 days back as `yy-mm-dd`, misread as `dd-mm-yy`. Built from
 * today so the swap always lands inside the cue's 60-day window.
 */
const SWAPPED_DATE_FIXTURE: ExtractedReceipt = (() => {
	const printed = new Date();
	printed.setDate(printed.getDate() - 20);
	const pad = (n: number) => String(n).padStart(2, "0");
	const misread = `${2000 + printed.getDate()}-${pad(printed.getMonth() + 1)}-${pad(printed.getFullYear() % 100)}T18:42:00`;
	return {
		...GROCERY_FIXTURE,
		receipt: { ...GROCERY_FIXTURE.receipt, transactionDate: misread },
	};
})();

/**
 * `GROCERY_FIXTURE` plus a bottle-deposit charge (+€0.30) and a refund voucher
 * (−€0.10), paid €13.65. The deposit lines sit among the items, the shape a
 * pending row extracted before ingest split them still has, so this also shows
 * `createReceiptDraft` folding them into one Deposits amount.
 */
const DEPOSITS_FIXTURE: ExtractedReceipt = {
	...GROCERY_FIXTURE,
	receipt: {
		...GROCERY_FIXTURE.receipt,
		totalPaidCents: 1365,
		items: [
			...GROCERY_FIXTURE.receipt.items,
			{
				rawName: "DEPOSITO EMBALAGEM",
				quantity: 3,
				unit: "pieces",
				unitPriceCents: 10,
				grossPriceCents: 30,
				discountCents: 0,
				totalPriceCents: 30,
				taxClass: "D",
				taxRatePercent: 0,
				isDeposit: true,
				category: "OTHER",
				subcategory: "Not Food",
				productType: "Deposit",
				pantryRelevant: false,
			},
			{
				rawName: "VALE REEMBOLSO DEPOSITOS",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: -10,
				grossPriceCents: -10,
				discountCents: 0,
				totalPriceCents: -10,
				taxClass: "D",
				taxRatePercent: 0,
				isDeposit: true,
				category: "OTHER",
				subcategory: "Not Food",
				productType: "Deposit",
				pantryRelevant: false,
			},
		],
	},
};

/**
 * A Continente receipt paid with store-card balance, as the scan misread it:
 * the card balance as a 99c receipt discount, the reported-only POUPANCA as a
 * 44c discount on the water, and TOTAL A PAGAR 0,00 as the total. Read right,
 * it is water 89c + deposit 10c = 99c paid.
 */
const CARD_BALANCE_FIXTURE: ExtractedReceipt = {
	store: {
		name: "CBD BOM SUCESSO",
		address: "Rua Joao Mendonca, 505 4464-503 Senhora da Hora",
	},
	receipt: {
		transactionDate: "2026-10-25T11:47:00",
		totalPaidCents: 0,
		currency: "EUR",
		basketDiscountCents: 99,
		depositCents: 10,
		items: [
			{
				rawName: "AGUA C/G.NAT.PEDRAS SALG.PET 1",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 89,
				grossPriceCents: 89,
				discountCents: 44,
				totalPriceCents: 45,
				taxClass: "B",
				taxRatePercent: 13,
				category: "BEVERAGES",
				subcategory: "Water",
				productType: "Sparkling water",
				pantryRelevant: true,
			},
		],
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
				subcategory: "Milk & Cream",
				productType: "Semi-skimmed milk",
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
				subcategory: "Fresh Fruit",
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
				subcategory: "Cured & Smoked Meat",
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

/** What the scan can leave open about a product, one item each. */
const PRODUCTS_FIXTURE: ExtractedReceipt = (() => {
	const line = {
		quantity: 1,
		unit: "pieces",
		unitPriceCents: null,
		discountCents: 0,
		taxClass: "B",
		taxRatePercent: 6,
		pantryRelevant: true,
	} as const;
	return {
		store: {
			name: "Continente Bom Dia",
			address: "R. de Santa Catarina 108, Porto",
		},
		receipt: {
			transactionDate: "2026-08-27T12:00:00",
			totalPaidCents: 1492,
			currency: "EUR",
			items: [
				{
					...line,
					rawName: "PAO MISTURA",
					grossPriceCents: 135,
					totalPriceCents: 135,
					category: "BAKERY",
					subcategory: "Bread & Rolls",
					productType: "Bread",
					scanPick: { productId: "bread" },
				},
				{
					...line,
					rawName: "FILETES PESCADA 400G",
					grossPriceCents: 499,
					totalPriceCents: 499,
					category: "FROZEN",
					subcategory: "Frozen Meat & Fish",
					productType: "Frozen hake",
					scanPick: {
						productId: "frozen-hake",
						choices: ["frozen-hake", "hake"],
					},
				},
				{
					...line,
					rawName: "ALHO NEGRO 100G",
					grossPriceCents: 399,
					totalPriceCents: 399,
					category: "PRODUCE",
					subcategory: "Fresh Vegetables",
					productType: "Black garlic",
					scanPick: {
						productId: null,
						choices: ["garlic"],
						suggested: {
							name: "Black garlic",
							subcategoryId: subcategoryIdFor("PRODUCE", "Fresh Vegetables"),
						},
					},
				},
				{
					...line,
					rawName: "XPTO 0014",
					grossPriceCents: 160,
					totalPriceCents: 160,
					category: "OTHER",
					subcategory: "",
					productType: "",
					scanPick: { productId: null, choices: [] },
				},
				{
					...line,
					rawName: "LIMA CAVIAR 50G",
					grossPriceCents: 299,
					totalPriceCents: 299,
					category: "PRODUCE",
					subcategory: "Fresh Fruit",
					productType: "Finger limes",
				},
			],
		},
	};
})();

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
	const discardFormId = useId();
	const groceryDraft = useReceiptDraft(GROCERY_FIXTURE);
	const nonFoodDraft = useReceiptDraft(NON_FOOD_FIXTURE);
	const reconcileDraftState = useReceiptDraft(RECONCILE_FIXTURE);
	const implausibleDateDraft = useReceiptDraft(IMPLAUSIBLE_DATE_FIXTURE);
	// Seeded the way the route seeds it — see `seedWithDateSwap`.
	const [swappedDateSeed] = useState(() =>
		seedWithDateSwap(SWAPPED_DATE_FIXTURE),
	);
	const swappedDateDraft = useReceiptDraft(swappedDateSeed.seed);
	const [swapConfirmed, setSwapConfirmed] = useState(false);
	const nonPurchaseDraft = useReceiptDraft(NON_PURCHASE_FIXTURE);
	const depositsDraft = useReceiptDraft(DEPOSITS_FIXTURE);
	const cardBalanceDraft = useReceiptDraft(CARD_BALANCE_FIXTURE);
	const productsDraft = useReceiptDraft(PRODUCTS_FIXTURE);
	const [dismissedGapKey, setDismissedGapKey] = useState<string | null>(null);
	const [dismissedImplausibleDate, setDismissedImplausibleDate] = useState<
		string | null
	>(null);
	const [dismissedNonPurchase, setDismissedNonPurchase] = useState(false);
	const [dismissedDuplicate, setDismissedDuplicate] = useState(false);

	const isSaving = active === "saving";
	const { draft, actions } =
		active === "non-food"
			? nonFoodDraft
			: active === "reconcile"
				? reconcileDraftState
				: active === "implausible-date"
					? implausibleDateDraft
					: active === "swapped-date"
						? swappedDateDraft
						: active === "non-purchase"
							? nonPurchaseDraft
							: active === "deposits"
								? depositsDraft
								: active === "card-balance"
									? cardBalanceDraft
									: active === "products"
										? productsDraft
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
		(active === "reconcile" || active === "card-balance") &&
		!reconciliation.matches &&
		gapKey !== dismissedGapKey;

	const datePlausibility = checkTransactionDatePlausibility(
		draft.transactionDate,
	);
	const yearCheck = checkTransactionYear(draft.transactionDate);
	const showDateCue =
		(active === "implausible-date" || active === "swapped-date") &&
		!datePlausibility.plausible &&
		(!yearCheck.inRange || draft.transactionDate !== dismissedImplausibleDate);
	const dateSwap = swappedDateSeed.swap;
	const showSwapCue =
		active === "swapped-date" &&
		dateSwap !== null &&
		!swapConfirmed &&
		onSameDay(draft.transactionDate, dateSwap.suggested);

	const showNonPurchaseCue =
		active === "non-purchase" &&
		NON_PURCHASE_FIXTURE.receipt.isPurchase === false &&
		!dismissedNonPurchase;

	// Outside the "Lines don't add up" state the gallery's fixtures aren't
	// meant to flag a gap, so any that does reads as already answered.
	const totals = totalsStatus(reconciliation, {
		totalEntered: draft.totalPaidInput.trim() !== "",
		dismissed: !showCue,
	});

	const waiting = describeUnfinished(draft);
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
						<div className="flex flex-col gap-2">
							<h1 className="text-2xl font-semibold tracking-tight">
								Review this receipt
							</h1>
						</div>

						{active === "duplicate" && !dismissedDuplicate && (
							<ReviewDuplicateNotice
								store="Continente Bom Dia"
								transactionDate={new Date("2026-08-25T00:00:00Z")}
								totalPaidCents={1345}
								currency="EUR"
								onDiscard={noop}
								onKeepReviewing={() => setDismissedDuplicate(true)}
								isSaving={isSaving}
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
									depositInput={draft.depositInput}
									basketDiscountInput={draft.basketDiscountInput}
									dateStatus={summaryDateStatus(
										showDateCue || showSwapCue,
										yearCheck,
									)}
									totalsStatus={totals}
									totalPaidWarning={showCue}
									dateCue={
										showSwapCue ? (
											<SwappedDateCue
												swap={dateSwap}
												canUseRead={checkTransactionYear(dateSwap.read).inRange}
												onConfirm={() => setSwapConfirmed(true)}
												onUseRead={() => {
													setDismissedImplausibleDate(dateSwap.read);
													actions.setTransactionDate(dateSwap.read);
												}}
											/>
										) : showDateCue ? (
											<DatePlausibilityCue
												transactionDate={draft.transactionDate}
												yearCheck={yearCheck}
												suggestion={datePlausibility.suggestion}
												onUseSuggestion={actions.setTransactionDate}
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
									onDepositChange={actions.setDepositInput}
									onDepositBlur={actions.commitDepositInput}
									onBasketDiscountChange={actions.setBasketDiscountInput}
									onBasketDiscountBlur={actions.commitBasketDiscountInput}
								/>

								<ReviewItemsPanel
									draft={draft}
									actions={actions}
									addedProducts={ADDED_PRODUCTS}
									reconciliation={reconciliation}
									totals={totals}
									onTotalsReviewed={(reviewed) =>
										setDismissedGapKey(reviewed ? gapKey : null)
									}
									previewUrl={null}
								/>

								<ReviewSaveBar
									headline={waiting}
									saveLabel="Save"
									saveDisabled={waiting !== null}
									isSaving={isSaving}
									onDiscard={noop}
									onLater={noop}
									onSaveAndNext={active === "batch" ? noop : undefined}
								/>
							</div>
						</div>
					</div>
				</Frame>

				{/* The gallery submits nowhere: confirming just closes it. */}
				<form
					id={discardFormId}
					hidden
					onSubmit={(e) => {
						e.preventDefault();
						setActive("review");
					}}
				/>
				<DiscardDialog
					open={active === "discard"}
					storeName={groceryDraft.draft.store.name}
					transactionDate={groceryDraft.draft.transactionDate}
					totalPaidCents={groceryDraft.draft.totalPaidCents}
					currency={groceryDraft.draft.currency}
					itemCount={groceryDraft.draft.items.length}
					previewUrl={null}
					onCancel={() => setActive("review")}
					formId={discardFormId}
					isSaving={false}
				/>
				{/* The gallery has no real navigation to block, so every button just closes it. */}
				<UnsavedChangesDialog
					open={active === "unsaved"}
					onStay={() => setActive("review")}
					onLeave={() => setActive("review")}
					onKeep={() => setActive("review")}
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
