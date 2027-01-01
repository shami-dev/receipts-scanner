import {
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { useOpenSheet, useShowSheet } from "~/components/dashboard/sheet-link";
import { PlusLine } from "~/components/line-icons";
import { NewItem } from "~/components/review/new-item";
import type { PhotoFollower } from "~/components/review/photo-follower";
import { productFieldId } from "~/components/review/product-input";
import { ReceiptPhoto } from "~/components/review/receipt-photo";
import { DATE_FIELD_ID, SlipHead } from "~/components/review/slip-head";
import { SlipItem } from "~/components/review/slip-item";
import { SlipNote } from "~/components/review/slip-note";
import { SlipCode, SlipSums } from "~/components/review/slip-sums";
import { useAnswers } from "~/components/review/use-answers";
import { WholeReceipt } from "~/components/review/whole-receipt";
import type { ReceiptDraftActions } from "~/hooks/use-receipt-draft";
import { vars } from "~/lib/css-vars";
import { formatCurrency, formatReceiptDate } from "~/lib/format";
import { isPackSizeReadable } from "~/lib/pack-size";
import { printedLines } from "~/lib/photo-follow";
import type { AddedNames } from "~/lib/product-filing";
import { addedProductsOn, movesAddedProduct } from "~/lib/product-search";
import {
	isBlankItem,
	type ReceiptDraft,
	withoutBlankItems,
} from "~/lib/receipt-draft";
import {
	firstProblem,
	isToCheck,
	missingItemFields,
} from "~/lib/receipt-draft-validation";
import {
	isRefused,
	type ReviewFacts,
	receiptQuestions,
} from "~/lib/review-questions";
import { reconcileDraft, totalsStatus } from "~/lib/review-reconciliation";
import { chainKeyOf } from "~/lib/store-chain";
import { displayStoreName } from "~/lib/store-name";

/** A row that opens in place: the receipt's head, or an item by its id. */
type Row = "head" | number;

interface OpenReceiptProps {
	/** The page's heading, for who can't see that it is a receipt. */
	title: string;
	/** What the bar at the top of a phone holds: the way back, and more. */
	back: ReactNode;
	draft: ReceiptDraft;
	actions: ReceiptDraftActions;
	/** The form as it was filled in at first, which is how the photo reads. */
	scanned: ReceiptDraft;
	facts: ReviewFacts;
	/** Questions not to ask, by their key. */
	settled?: readonly string[];
	/** The products this account has added to the list. */
	addedProducts: AddedNames;
	/** On how many other saved receipts an item's change could be made as well,
	 * by the item's id (`changesElsewhere`). */
	elsewhere?: ReadonlyMap<number, number>;
	previewUrl: string | null;
	/** Something is being sent. */
	isBusy: boolean;
	/** `acknowledgedDuplicateId` is the saved twin the person knows about. */
	onSave: (acknowledgedDuplicateId: string | null) => void;
	/** Left out where it can't be discarded. */
	onDiscard?: () => void;
	/** The bar under it, which ends the work on it. */
	bar: (work: BarWork) => ReactNode;
}

/** What the bar needs to know of the receipt above it. */
export interface BarWork {
	/** How many things are left to check. */
	toCheck: number;
	/** Goes to the next of them. */
	onNext: () => void;
	/** Saves, unless something has to be put right first. */
	onSave: () => void;
}

/**
 * One receipt to check against its photo: the paper on the left or above, the
 * items as short lines beside or under it, and one bar with Save.
 *
 * One row is open at a time and keeps its place on the screen when it opens or
 * closes, so the finger, the eye and the photo stay where they were. What needs
 * an answer is asked where it stands, and "2 to check" goes from one to the
 * next.
 */
export function OpenReceipt({
	title,
	back,
	draft,
	actions,
	scanned,
	facts,
	settled,
	addedProducts,
	elsewhere,
	previewUrl,
	isBusy,
	onSave,
	onDiscard,
	bar,
}: OpenReceiptProps) {
	const { items, currency } = draft;
	const { answered, answer } = useAnswers(settled);
	const [openRow, setOpenRow] = useState<Row | null>(null);
	/** The item being added, until it is added or its row is left. `isAsked` once
	 * it was to be added with something missing. */
	const [newItem, setNewItem] = useState<{
		id: number;
		isAsked: boolean;
		/** The items there were before it. */
		before: ReceiptDraft["items"];
	} | null>(null);
	const adding = newItem?.id === openRow ? newItem : null;
	const addButtonRef = useRef<HTMLButtonElement>(null);
	/** Save was turned away, so what stopped it is marked until it is put right. */
	const [isTurnedAway, setIsTurnedAway] = useState(false);
	const rowsRef = useRef<HTMLDivElement>(null);
	const followerRef = useRef<PhotoFollower | null>(null);
	const { sheet, close } = useOpenSheet();
	const showSheet = useShowSheet();

	const added = useMemo(
		() => addedProductsOn(draft, addedProducts),
		[draft, addedProducts],
	);
	const sums = useMemo(() => reconcileDraft(draft), [draft]);
	const chainKey = chainKeyOf(draft.store.name, draft.store.address ?? null);
	const lines = useMemo(
		() => printedLines(scanned, chainKey),
		[scanned, chainKey],
	);
	const storeName = displayStoreName(draft.store.name.trim()) || "a store";

	const questions = receiptQuestions(draft, facts, answered);
	const totals = totalsStatus(sums, {
		totalEntered: draft.totalPaidInput.trim() !== "",
		dismissed: !questions.some(({ kind }) => kind === "total"),
	});
	/** Nothing to point at while it is still being filled in. */
	const needsCheck = (entry: (typeof items)[number]) =>
		entry.id !== adding?.id && isToCheck(entry);
	const itemsToCheck = items.filter(needsCheck);
	const counted = useMemo(() => withoutBlankItems(draft), [draft]);
	const problem = isTurnedAway ? firstProblem(counted) : null;

	const { toggle, leave, reach, faceOf } = useRows({
		rowsRef,
		followerRef,
		openRow,
		setOpenRow,
		onLeave: (row) => {
			setNewItem(null);
			const left = items.find(({ id }) => id === row);
			if (left && isBlankItem(left)) actions.removeItem(left.id);
		},
	});

	/** Where "2 to check" was last, to go on from there. */
	const lastStop = useRef(Number.NEGATIVE_INFINITY);
	const goToNext = () => {
		const stops = [
			...(questions.length > 0 ? [-1] : []),
			...items.flatMap((entry, index) => (needsCheck(entry) ? [index] : [])),
		];
		const next = stops.find((stop) => stop > lastStop.current) ?? stops[0];
		if (next === undefined) return;
		lastStop.current = next;
		goTo(next === -1 ? "head" : items[next].id);
	};
	const goTo = (row: Row) => {
		leave();
		reach(row);
		faceOf(row)?.focus({ preventScroll: true });
	};

	/** Opens a row at one of its fields. Focused in the same tap: later, a phone
	 * wouldn't bring up its keyboard. */
	const openAt = (row: Row, fieldId: string) => {
		if (openRow !== row) toggle(row, { isInstant: true });
		document.getElementById(fieldId)?.focus();
	};
	const addItem = () => {
		if (adding) {
			reach(adding.id);
			document.getElementById(productFieldId(items.length - 1))?.focus();
			return;
		}
		leave();
		flushSync(() => {
			actions.addItem();
			setNewItem({ id: draft.nextItemId, isAsked: false, before: items });
		});
		openAt(draft.nextItemId, productFieldId(items.length));
	};
	/** The button is back where the form was, for the next one. */
	const focusAddButton = () =>
		addButtonRef.current?.focus({ preventScroll: true });
	/** Says what the new item needs and goes there. False when nothing is missing. */
	const askNewItem = (id: number): boolean => {
		const index = items.findIndex((entry) => entry.id === id);
		const entry = items[index];
		const [missing] = missingItemFields(entry);
		const field =
			missing === "price"
				? "total"
				: (missing ?? (isPackSizeReadable(entry.item) ? null : "size"));
		if (field === null) return false;
		flushSync(() => setNewItem((now) => now && { ...now, isAsked: true }));
		document.getElementById(`item-${index}-${field}`)?.focus();
		return true;
	};
	const finishAdding = (id: number) => {
		if (askNewItem(id)) return;
		toggle(id);
		focusAddButton();
	};
	const cancelAdding = (id: number) => {
		const before = faceOf(id)?.getBoundingClientRect().top;
		// A category chosen in the form moved the same product in other rows too.
		const moved = adding?.before.find((was) =>
			items.some(
				(now) =>
					now.id === was.id &&
					now.item.productType === was.item.productType &&
					(now.item.category !== was.item.category ||
						now.item.subcategory !== was.item.subcategory),
			),
		);
		flushSync(() => {
			if (moved) actions.setItemPlace(moved.id, moved.item);
			setNewItem(null);
			setOpenRow(null);
			actions.removeItem(id);
		});
		const after = addButtonRef.current?.getBoundingClientRect().top;
		if (before !== undefined && after !== undefined) {
			window.scrollBy({ top: after - before, behavior: "instant" });
		}
		focusAddButton();
	};
	const removeItem = (id: number, index: number) => {
		const neighbour = items[index + 1] ?? items[index - 1];
		flushSync(() => {
			setOpenRow(null);
			actions.removeItem(id);
		});
		if (neighbour) faceOf(neighbour.id)?.focus({ preventScroll: true });
	};

	// A second copy is the one thing worth stopping a Save for: once, to show it.
	const twinId = facts.duplicate?.id ?? null;
	const isTwinOpen = questions.some(({ kind }) => kind === "duplicate");
	const shownTwinId = useRef<string | null>(null);
	const save = () => {
		// An empty new item isn't a problem to go to: it goes, as it does when any
		// other row is opened, and the rest is saved.
		if (items.some((entry) => entry.id === openRow && isBlankItem(entry))) {
			leave();
			latestSave.current();
			return;
		}
		const found = firstProblem(draft);
		if (found || questions.some(isRefused)) {
			if (adding && found?.itemId === adding.id && askNewItem(adding.id))
				return;
			setIsTurnedAway(true);
			goTo(found?.itemId ?? "head");
			return;
		}
		if (isTwinOpen && shownTwinId.current !== twinId) {
			shownTwinId.current = twinId;
			goTo("head");
			return;
		}
		onSave(twinId);
	};
	const latestSave = useRef(save);
	useLayoutEffect(() => {
		latestSave.current = save;
	});
	// Save can turn one up that wasn't there when this page opened.
	const knownTwinId = useRef(twinId);
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a new twin moves the page
	useEffect(() => {
		if (knownTwinId.current === twinId) return;
		knownTwinId.current = twinId;
		if (twinId === null) return;
		shownTwinId.current = twinId;
		const frame = requestAnimationFrame(() => goTo("head"));
		return () => cancelAnimationFrame(frame);
	}, [twinId]);

	return (
		<section className="desk" aria-labelledby="open-receipt-title">
			<h1 id="open-receipt-title" className="sr-only">
				{title}
			</h1>
			<div className="open-bar">{back}</div>

			<div className="bench">
				{previewUrl && (
					<ReceiptPhoto
						previewUrl={previewUrl}
						storeName={storeName}
						chainKey={chainKey}
						lines={lines}
						openRow={openRow === null ? null : String(openRow)}
						rowsRef={rowsRef}
						followerRef={followerRef}
						onOpen={() => showSheet("photo")}
					/>
				)}
				<div ref={rowsRef} className="reads">
					<div className="drop-shadow-[0_6px_14px_var(--paper-shadow)]">
						<div className="review-slip">
							<div data-line="head">
								<SlipHead
									draft={draft}
									actions={actions}
									totals={totals}
									problem={problem?.itemId === null ? problem.message : null}
									isOpen={openRow === "head"}
									onToggle={() => toggle("head")}
									onDone={() => toggle("head")}
								/>
								{questions.map((question) => (
									<SlipNote
										key={question.key}
										question={question}
										draft={draft}
										actions={actions}
										answer={answer}
										isBusy={isBusy}
										onDiscard={onDiscard}
										onTypeDate={() => openAt("head", DATE_FIELD_ID)}
										onAddItem={addItem}
									/>
								))}
							</div>
							<div aria-hidden className="paper-rule mx-1 my-2" />
							<ul>
								{items.map((entry, index) =>
									entry.id === adding?.id ? (
										<NewItem
											key={entry.id}
											entry={entry}
											index={index}
											added={added}
											movesProduct={movesAddedProduct(entry, addedProducts)}
											currency={currency}
											actions={actions}
											isAsked={adding.isAsked}
											onAdd={() => finishAdding(entry.id)}
											onCancel={() => cancelAdding(entry.id)}
										/>
									) : (
										<SlipItem
											key={entry.id}
											entry={entry}
											index={index}
											added={added}
											movesProduct={movesAddedProduct(entry, addedProducts)}
											currency={currency}
											actions={actions}
											canRemove={items.length > 1}
											elsewhere={elsewhere?.get(entry.id)}
											problem={
												problem?.itemId === entry.id ? problem.message : null
											}
											isOpen={openRow === entry.id}
											onToggle={() => toggle(entry.id)}
											onSomethingElse={() =>
												openAt(entry.id, productFieldId(index))
											}
											onRemove={() => removeItem(entry.id, index)}
										/>
									),
								)}
							</ul>
							{!adding && (
								<button
									ref={addButtonRef}
									type="button"
									data-face
									onClick={addItem}
									className="row-face focus-ring-inset cursor-pointer"
								>
									<span
										className="row-tile"
										style={vars({ "--hue": "var(--role-rule)" })}
									>
										<PlusLine className="size-5" />
									</span>
									<span className="row-span-2 self-center font-medium text-base">
										Add an item
									</span>
								</button>
							)}
							<div aria-hidden className="paper-rule mx-1 my-2" />
							<SlipSums draft={counted} sums={sums} />
							<SlipCode items={counted.items} />
						</div>
					</div>
				</div>
			</div>

			{bar({
				toCheck: questions.length + itemsToCheck.length,
				onNext: goToNext,
				onSave: save,
			})}
			{sheet === "photo" && previewUrl && (
				<WholeReceipt
					previewUrl={previewUrl}
					storeName={storeName}
					note={`${formatReceiptDate(draft.transactionDate)}, ${formatCurrency(draft.totalPaidCents, currency)}`}
					onClose={close}
				/>
			)}
		</section>
	);
}

/** The rows on the page, by their `data-line`: opening, closing, going to one. */
function useRows({
	rowsRef,
	followerRef,
	openRow,
	setOpenRow,
	onLeave,
}: {
	rowsRef: RefObject<HTMLElement | null>;
	followerRef: RefObject<PhotoFollower | null>;
	openRow: Row | null;
	setOpenRow: (row: Row | null) => void;
	/** The open row is about to close. */
	onLeave: (row: Row) => void;
}) {
	const find = (row: Row) =>
		rowsRef.current?.querySelector<HTMLElement>(`[data-line="${row}"]`) ?? null;
	const faceOf = (row: Row) =>
		find(row)?.querySelector<HTMLElement>("[data-face]") ?? null;

	const reach = (row: Row, how?: { isInstant?: boolean }) => {
		if (followerRef.current) followerRef.current.reach(String(row), how);
		// No photo to keep clear of.
		else find(row)?.scrollIntoView({ block: "nearest" });
	};
	/** Changes the page and scrolls by as much as that moved the row. */
	const keepInPlace = (row: Row, change: () => void) => {
		const before = faceOf(row)?.getBoundingClientRect().top;
		flushSync(change);
		const after = faceOf(row)?.getBoundingClientRect().top;
		if (before === undefined || after === undefined) return;
		window.scrollBy({ top: after - before, behavior: "instant" });
	};
	const toggle = (row: Row, how?: { isInstant?: boolean }) => {
		const isClosing = openRow === row;
		keepInPlace(row, () => {
			if (openRow !== null) onLeave(openRow);
			setOpenRow(isClosing ? null : row);
		});
		reach(row, how);
		if (isClosing) faceOf(row)?.focus({ preventScroll: true });
	};
	const leave = () => {
		if (openRow === null) return;
		flushSync(() => {
			onLeave(openRow);
			setOpenRow(null);
		});
	};
	useEffect(() => {
		// Rows put back by a reload can be past the last one now.
		if (
			openRow !== null &&
			!rowsRef.current?.querySelector(`[data-line="${openRow}"]`)
		) {
			setOpenRow(null);
		}
	});
	return { toggle, leave, reach, faceOf };
}
