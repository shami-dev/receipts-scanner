import { Autocomplete } from "@base-ui/react/autocomplete";
import { type FocusEvent, useEffect, useRef, useState } from "react";
import {
	COMBOBOX_OPTION,
	COMBOBOX_POPUP,
	ComboboxInput,
} from "~/components/ui/combobox";
import {
	type FoundProduct,
	nameToAdd,
	type ProductChoice,
	productCalled,
	productsBeforeTyping,
	searchProducts,
} from "~/lib/product-search";
import type { ReceiptItemDraft } from "~/lib/receipt-draft";
import { placePath } from "~/lib/receipt-taxonomy";

/** The `id` of an item's Product field, to focus it from outside the row. */
export function productFieldId(index: number): string {
	return `item-${index}-product`;
}

interface ProductInputProps {
	entry: ReceiptItemDraft;
	/** The row's place in the list, for the field's id. */
	index: number;
	/** The product the item is now, or null while it has none. */
	product: string | null;
	/** The products that aren't on the list but can be picked (`addedProductsOn`). */
	added: readonly ProductChoice[];
	onPick: (product: ProductChoice) => void;
	/** With the label inside the field, as the open receipt has them all. */
	isCell?: boolean;
}

/** One line of the list: a product, or the typed name to add as one. */
type Choice =
	| { isNew: false; product: FoundProduct }
	| { isNew: true; product: ProductChoice };

/** What to keep free under the field for the list: its height, and a gap. */
const LIST_ROOM = 332;
/** What to keep free above it, its label, where no photo is pinned there. */
const LABEL_ROOM = 40;

/**
 * Scrolls a field up as far as its list needs, but not under the pinned photo:
 * that is what its scroll margin is for (`belowPinnedPhoto`). Measured against
 * what is left on screen above a phone's keyboard.
 */
function makeRoomForList(field: HTMLElement) {
	const { top, bottom } = field.getBoundingClientRect();
	const screen = window.visualViewport;
	const screenTop = screen?.offsetTop ?? 0;
	const screenBottom = screenTop + (screen?.height ?? window.innerHeight);
	const short = bottom + LIST_ROOM - screenBottom;
	const margin = Number.parseFloat(getComputedStyle(field).scrollMarginTop);
	const spare = top - screenTop - Math.max(margin || 0, LABEL_ROOM);
	if (short > 0 && spare > 0) window.scrollBy(0, Math.min(short, spare));
}

/**
 * The Product field: what an item is, picked from the list. Its category comes
 * with it.
 *
 * Opened, it shows what the item is and could be. Typing searches every
 * product, in the words the list has for it in three languages, and highlights
 * the first, so Enter picks it. A name that isn't there, in any spelling, gets
 * its own "Add".
 *
 * Only a pick changes the item. Text left without one goes back to the product
 * that was there, so half a word never becomes a product.
 */
export function ProductInput({
	entry,
	index,
	product,
	added,
	onPick,
	isCell = false,
}: ProductInputProps) {
	const id = productFieldId(index);
	const input = useRef<HTMLInputElement>(null);
	const [open, setOpen] = useState(false);
	// Null until something is typed: the field then has the product's name in
	// it, and searching for that would hide the alternatives.
	const [typed, setTyped] = useState<string | null>(null);
	// On only for the render after a keystroke. Left on, Base UI carries the
	// highlight over to the next text, and Enter would pick another product
	// than the first.
	const [justTyped, setJustTyped] = useState(false);
	useEffect(() => {
		if (justTyped) setJustTyped(false);
	}, [justTyped]);

	const isSearching = typed !== null && typed.trim() !== "";
	// Only for an open field, as a receipt has many of them.
	const found = !open
		? []
		: isSearching
			? searchProducts(typed, added)
			: productsBeforeTyping(entry);
	const newName = open && isSearching ? nameToAdd(typed, added, found) : null;
	const choices: Choice[] = [
		...found.map((product) => ({ isNew: false, product }) as const),
		...(newName === null
			? []
			: ([
					{ isNew: true, product: productCalled(newName, entry, added) },
				] as const)),
	];
	const showsList = open && choices.length > 0;

	// The keyboard comes up after the field is focused, and takes the room that
	// was there.
	useEffect(() => {
		if (!showsList) return;
		const makeRoom = () => {
			if (input.current) makeRoomForList(input.current);
		};
		makeRoom();
		const screen = window.visualViewport;
		screen?.addEventListener("resize", makeRoom);
		return () => screen?.removeEventListener("resize", makeRoom);
	}, [showsList]);

	const close = () => {
		setOpen(false);
		setTyped(null);
	};
	const pick = (choice: Choice) => {
		const { name, category, subcategory } = choice.product;
		onPick({ name, category, subcategory });
		close();
		// Puts a phone's keyboard away. With a real one, Tab goes on from here.
		if (window.matchMedia("(pointer: coarse)").matches) input.current?.blur();
	};

	return (
		<div className={isCell ? "cell col-span-full" : "flex flex-col gap-2"}>
			<label
				htmlFor={id}
				className={
					isCell ? undefined : "text-sm font-medium text-base-content/70"
				}
			>
				Product
			</label>
			<Autocomplete.Root
				items={choices}
				filter={null}
				itemToStringValue={(choice: Choice) => choice.product.name}
				value={typed ?? product ?? ""}
				onValueChange={(next, details) => {
					if (details.reason === "input-change") {
						setTyped(next);
						setJustTyped(true);
						setOpen(true);
					} else if (details.reason === "clear-press") {
						setTyped("");
						setOpen(true);
						input.current?.focus();
					} else {
						// Escape would empty the field, and a pick puts its name in by
						// itself.
						details.cancel();
					}
				}}
				open={showsList}
				onOpenChange={(next) => {
					if (next) setOpen(true);
					else close();
				}}
				openOnInputClick
				autoHighlight={justTyped}
			>
				<ComboboxInput
					ref={input}
					id={id}
					isCell={isCell}
					autoComplete="off"
					autoCapitalize="off"
					spellCheck={false}
					enterKeyHint="done"
					placeholder="Type a few letters"
					clearLabel="Clear product"
					triggerLabel="Show products"
					onFocus={(event: FocusEvent<HTMLInputElement>) => {
						event.currentTarget.select();
						setOpen(true);
					}}
					onBlur={close}
					onKeyDown={(event) => {
						// It picks the highlighted product, and never saves the receipt.
						if (event.key === "Enter") event.preventDefault();
					}}
				/>
				<Autocomplete.Portal>
					<Autocomplete.Positioner
						sideOffset={2}
						collisionAvoidance={{ side: "none" }}
						// Over the save bar.
						className="z-30 w-(--anchor-width)"
					>
						<Autocomplete.Popup
							aria-label="Products"
							// A tap on the list must not take the focus from the field:
							// leaving it closes the list before the tap lands.
							onMouseDown={(event) => event.preventDefault()}
							className={`max-h-[min(20rem,var(--available-height))] ${COMBOBOX_POPUP}`}
						>
							<Autocomplete.List>
								{(choice: Choice) => (
									<div key={`${choice.isNew}:${choice.product.name}`}>
										{choice.isNew && found.length > 0 && (
											<div aria-hidden className="my-1 h-px bg-hairline" />
										)}
										<Autocomplete.Item
											value={choice}
											onClick={() => pick(choice)}
											className={`break-words ${choice.isNew ? "py-3" : "py-2"} ${COMBOBOX_OPTION}`}
										>
											{choice.isNew ? (
												`Add “${choice.product.name}”`
											) : (
												<ProductOption {...choice.product} />
											)}
										</Autocomplete.Item>
									</div>
								)}
							</Autocomplete.List>
						</Autocomplete.Popup>
					</Autocomplete.Positioner>
				</Autocomplete.Portal>
			</Autocomplete.Root>
		</div>
	);
}

function ProductOption({ name, via, ...place }: FoundProduct) {
	return (
		<span className="flex flex-col">
			<span className="flex items-baseline justify-between gap-3">
				<span className="font-medium">{name}</span>
				{via && (
					<span className="text-right text-base-content/70 text-xs">{via}</span>
				)}
			</span>
			<span className="text-base-content/70 text-xs">{placePath(place)}</span>
		</span>
	);
}
