import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { SheetLink, useOpenSheet } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import {
	BackLine,
	BinLine,
	CheckLine,
	ExpandLine,
	GoLine,
	PencilLine,
} from "~/components/line-icons";
import { ItemSheet } from "~/components/receipts/item-sheet";
import { FROM_LIST, Stripes } from "~/components/receipts/paper-slip";
import { Note, Pick as PickButton } from "~/components/review/slip-note";
import { SlipSums } from "~/components/review/slip-sums";
import { WholeReceipt } from "~/components/review/whole-receipt";
import { formatCurrency, formatReceiptDate } from "~/lib/format";
import { itemLook } from "~/lib/item-look";
import { itemRow } from "~/lib/item-row";
import type { ExtractedReceipt } from "~/lib/openai.server";
import type { Neighbour, ReceiptContext } from "~/lib/receipt-context";
import { createReceiptDraft } from "~/lib/receipt-draft";
import { listHref, receiptHref } from "~/lib/receipts-link";
import { reconcileDraft } from "~/lib/review-reconciliation";
import { gapLabel } from "~/lib/to-review-rows";

interface SavedReceiptProps {
	extracted: ExtractedReceipt;
	storeName: string;
	/** Null for one saved without its photo. */
	photo: { url: string; small: string } | null;
	context: ReceiptContext;
	/** Left out where it can't be changed (the demo). */
	manage?: { editHref: string; isDeleting: boolean; onDelete: () => void };
}

/** Kept with the editor's address, which then is one step from this page. */
export const FROM_RECEIPT = { isFromReceipt: true };

/** What the entry of this page in the history says about the one before it. */
const isFromList = (state: unknown): boolean =>
	(state as Partial<typeof FROM_LIST> | null)?.isFromList === true;

/**
 * One saved receipt: what was paid, where and on what, on paper of its own. The
 * photo is clipped to it, and lies beside it where there is room. Its sums are
 * worked out again over what is saved, so a receipt that doesn't add up says so.
 */
export function SavedReceipt({
	extracted,
	storeName,
	photo,
	context,
	manage,
}: SavedReceiptProps) {
	const { state } = useLocation();
	const { sheet, close } = useOpenSheet();
	const draft = useMemo(() => createReceiptDraft(extracted), [extracted]);
	const sums = useMemo(() => reconcileDraft(draft), [draft]);
	const { receipt, store } = extracted;
	const { currency } = receipt;
	const { found, copyOf, stripes, times } = context;
	useScrollToFound(found[0]);

	const total = formatCurrency(receipt.totalPaidCents, currency);
	const day = formatReceiptDate(receipt.transactionDate);
	const openItem = /^item-(\d+)$/.exec(sheet ?? "")?.[1];
	const openAt = openItem === undefined ? -1 : Number(openItem);
	const openEntry = draft.items[openAt];
	return (
		<section className="desk saved" aria-labelledby="saved-receipt-title">
			<div className="saved-bar">
				<BackToList month={context.month} />
				{manage && (
					<>
						<button
							type="button"
							disabled={manage.isDeleting}
							onClick={manage.onDelete}
							className="press-ink hidden h-11 cursor-pointer items-center gap-2 rounded-key px-3 font-medium text-danger-ink disabled:opacity-50 desk:flex"
						>
							<BinLine className="size-5" />
							{manage.isDeleting ? "Deleting…" : "Delete"}
						</button>
						<Link
							to={manage.editHref}
							state={{ ...state, ...FROM_RECEIPT }}
							className="focus-ring flex h-11 items-center gap-2 rounded-key border border-rule/55 bg-card pr-4 pl-3 font-semibold text-ink hover:border-rule"
						>
							<PencilLine className="size-5" />
							Edit
						</Link>
					</>
				)}
			</div>

			<div className="bench">
				{photo && (
					<PhotoBeside key={photo.url} url={photo.url} store={storeName} />
				)}
				<div className="reads">
					<div className="relative drop-shadow-[0_6px_14px_var(--paper-shadow)]">
						{photo && (
							<PhotoClipped
								key={photo.small}
								url={photo.small}
								store={storeName}
							/>
						)}
						<div className="review-slip">
							<header className="px-1 pt-5 pb-1 text-center">
								<Total text={total} />
								<h1
									id="saved-receipt-title"
									className="mt-1 wrap-anywhere text-balance font-semibold text-lg leading-6"
								>
									{storeName}
								</h1>
								<p className="font-medium font-mono text-base-content text-base tracking-[-0.04em] [word-spacing:-0.2em]">
									{day}
								</p>
								{store.address && (
									<p className="mx-auto max-w-80 text-balance text-base-content text-sm">
										{store.address}
									</p>
								)}
							</header>
							{copyOf && <CopyNote of={copyOf} manage={manage} />}
							<div aria-hidden className="paper-rule mx-1 my-2" />
							<ul>
								{draft.items.map((entry, index) => {
									const { name, printedName, detail, price, isFood } =
										itemRow(entry);
									const isFound = found.includes(index);
									return (
										<li
											key={entry.id}
											data-found={isFound || undefined}
											className="saved-item"
										>
											<SheetLink sheet={`item-${index}`} className="row-face">
												<FoodPicture
													name={itemLook(entry.item).picture}
													className="row-span-2 size-9 self-center"
												/>
												<span className="font-medium text-base leading-5">
													{isFound && (
														<span className="sr-only">
															Matches your search.{" "}
														</span>
													)}
													{name}
												</span>
												<span className="printed text-right text-base leading-5">
													{price}
												</span>
												<span className="row-under">
													<span>
														{printedName}
														{!isFood && (
															<span className="slip-tag">
																{printedName && (
																	<span className="sr-only">, </span>
																)}
																Not food
															</span>
														)}
													</span>
													{detail && <span>{detail}</span>}
												</span>
												<GoLine className="row-arrow" />
											</SheetLink>
										</li>
									);
								})}
							</ul>
							<div aria-hidden className="paper-rule mx-1 my-2" />
							<SlipSums draft={draft} sums={sums} />
							{sums.matches ? (
								<p className="mt-3 flex items-center justify-center gap-2 font-medium">
									<CheckLine className="size-5" />
									Totals match
								</p>
							) : (
								<p className="trip-twice mx-auto mt-3 w-fit">
									<span aria-hidden className="bang">
										!
									</span>
									{gapLabel(sums.gapCents, currency)}
								</p>
							)}
							<div aria-hidden className="slip-code mx-1 mt-4">
								<Stripes stripes={stripes} />
							</div>
						</div>
					</div>
					{manage && (
						<button
							type="button"
							disabled={manage.isDeleting}
							onClick={manage.onDelete}
							className="press-ink mx-auto mt-3 flex h-12 cursor-pointer items-center gap-2 rounded-key px-4 font-medium text-danger-ink disabled:opacity-50 desk:hidden"
						>
							<BinLine className="size-5" />
							{manage.isDeleting ? "Deleting…" : "Delete receipt"}
						</button>
					)}
					<OtherReceipts {...context} />
				</div>
			</div>

			{sheet === "photo" && photo && (
				<WholeReceipt
					previewUrl={photo.url}
					storeName={storeName}
					note={`${day}, ${total}`}
					onClose={close}
				/>
			)}
			{openEntry && times[openAt] && (
				<ItemSheet
					entry={openEntry}
					currency={currency}
					times={times[openAt]}
					onClose={close}
				/>
			)}
		</section>
	);
}

/**
 * For a second photo of a receipt that was saved before, whether it was kept on
 * purpose or from before reviews asked about it.
 */
function CopyNote({
	of,
	manage,
}: { of: string } & Pick<SavedReceiptProps, "manage">) {
	const [params] = useSearchParams();
	const { state } = useLocation();
	return (
		<Note
			title="Looks like a copy"
			text="You have another receipt with the same store, date, items and total. Only one of them is counted."
		>
			<Link
				to={receiptHref(of, params)}
				replace
				state={isFromList(state) ? FROM_LIST : undefined}
				className="slip-pick flex min-h-11 items-center rounded-key bg-card px-3 font-semibold text-base text-ink leading-5"
			>
				Open the other one
			</Link>
			{manage && (
				<PickButton isDisabled={manage.isDeleting} onPick={manage.onDelete}>
					Delete this one
				</PickButton>
			)}
		</Note>
	);
}

/** One step back to the list it was opened from, as it was left. */
function BackToList({ month }: { month: string }) {
	const { state } = useLocation();
	const [params] = useSearchParams();
	const navigate = useNavigate();
	return (
		<Link
			to={listHref(params, { period: month })}
			onClick={(event) => {
				const isPlain = !(event.metaKey || event.ctrlKey || event.shiftKey);
				if (!isPlain || !isFromList(state)) return;
				event.preventDefault();
				navigate(-1);
			}}
			className="press-ink mr-auto flex h-12 items-center gap-1 rounded-key pr-3 pl-2 font-semibold text-ink desk:hidden"
		>
			<BackLine className="size-5" />
			Receipts
		</Link>
	);
}

function Total({ text }: { text: string }) {
	const [whole, cents] = text.split(".");
	return (
		<p
			className="slip-total font-mono"
			data-long={text.length > 8 || undefined}
		>
			<span className="sr-only">{text}</span>
			<span aria-hidden>
				{whole}
				{cents !== undefined && (
					<>
						<b>.</b>
						{cents}
					</>
				)}
			</span>
		</p>
	);
}

/**
 * Both photos ask for it as `WholeReceipt` does, or Safari would hand that one
 * a copy it can't read. The one that is hidden isn't loaded.
 */
const PHOTO = { crossOrigin: "anonymous", loading: "lazy" } as const;

/** Small, with a paper clip, while there is no room beside the receipt. */
function PhotoClipped({ url, store }: { url: string; store: string }) {
	const [isBroken, setIsBroken] = useState(false);
	return (
		<SheetLink sheet="photo" className="clip" aria-label="See the photo">
			{isBroken ? (
				<span className="clip-photo" />
			) : (
				<img
					{...PHOTO}
					src={url}
					alt={`Receipt from ${store}`}
					className="clip-photo"
					onError={() => setIsBroken(true)}
				/>
			)}
			<svg
				aria-hidden="true"
				viewBox="0 0 16 34"
				fill="none"
				className="clip-wire"
			>
				<path d="M4 11v14a4 4 0 0 0 8 0V7a3 3 0 0 0-6 0v16" />
			</svg>
		</SheetLink>
	);
}

function PhotoBeside({ url, store }: { url: string; store: string }) {
	const [isBroken, setIsBroken] = useState(false);
	return (
		<SheetLink sheet="photo" className="photo-beside">
			{isBroken ? (
				<span className="font-medium text-white">Couldn't load the photo</span>
			) : (
				<img
					{...PHOTO}
					src={url}
					alt={`Receipt from ${store}`}
					onError={() => setIsBroken(true)}
				/>
			)}
			<span className="shot-corner">
				<ExpandLine className="size-5" />
				<span className="sr-only">See the whole receipt</span>
			</span>
		</SheetLink>
	);
}

/** The ones before and after it, at its foot on a phone. */
function OtherReceipts({
	older,
	newer,
}: Pick<ReceiptContext, "older" | "newer">) {
	if (!older && !newer) return null;
	return (
		<nav
			aria-label="Other receipts"
			className="mt-2 grid grid-cols-2 gap-2 border-rule/45 border-t pt-2 desk:hidden"
		>
			{older && (
				<OtherReceipt to={older} label="Older">
					<BackLine className="size-5 shrink-0 text-ink" />
				</OtherReceipt>
			)}
			{newer && (
				<OtherReceipt to={newer} label="Newer" isNewer>
					<GoLine className="size-5 shrink-0 text-ink" />
				</OtherReceipt>
			)}
		</nav>
	);
}

function OtherReceipt({
	to: { id, store, day },
	label,
	isNewer = false,
	children,
}: {
	to: Neighbour;
	label: string;
	isNewer?: boolean;
	children: React.ReactNode;
}) {
	const [params] = useSearchParams();
	const { state } = useLocation();
	return (
		<Link
			to={receiptHref(id, params)}
			// Back still leads to the list.
			replace
			state={isFromList(state) ? FROM_LIST : undefined}
			prefetch="intent"
			className={`press-ink flex min-h-13 min-w-0 items-center gap-2 rounded-lg px-1 ${isNewer ? "col-start-2 flex-row-reverse text-right" : ""}`}
		>
			{children}
			<span className="min-w-0 text-sm">
				<span className="sr-only">{`${label}: `}</span>
				<span className="block truncate font-medium text-base text-ink leading-5">
					{store}
				</span>
				{day}
			</span>
		</Link>
	);
}

/** On opening, and never under someone already reading. */
function useScrollToFound(first: number | undefined) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, for the receipt that was opened
	useEffect(() => {
		if (first === undefined || first < 3) return;
		const frame = requestAnimationFrame(() =>
			document
				.querySelector("[data-found]")
				?.scrollIntoView({ block: "center" }),
		);
		return () => cancelAnimationFrame(frame);
	}, []);
}
