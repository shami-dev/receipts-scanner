import { Autocomplete } from "@base-ui/react/autocomplete";
import { useEffect, useRef, useState } from "react";
import {
	COMBOBOX_OPTION,
	COMBOBOX_POPUP,
	ComboboxInput,
} from "~/components/ui/combobox";
import {
	closeProductType,
	savedProductType,
	searchProductTypes,
} from "~/lib/product-type-match";

interface ProductTypeInputProps {
	/** The row's place in the list, for ids and labels. */
	index: number;
	value: string;
	/** The name on the receipt: what Save files a blank product type under. */
	printedName: string;
	/** The products of this item's subcategory: the list's, then the account's own. */
	saved: readonly string[];
	/** Called on every keystroke. */
	onChange: (value: string) => void;
	/** Called once a name is picked, or typed and left. */
	onSettled: (value: string) => void;
}

/** One line of the list: a saved name, or the typed one to add. */
interface Choice {
	name: string;
	isNew: boolean;
}

/** Brings the current name into view when a long list opens. */
function scrollToCurrent(option: HTMLElement | null) {
	const popup = option?.closest<HTMLElement>("[data-product-types]");
	if (!option || !popup) return;
	popup.scrollTop =
		option.offsetTop - (popup.clientHeight - option.offsetHeight) / 2;
}

/**
 * The Product type field: pick a saved name, or add a new one on purpose.
 *
 * Opened, it lists every name in the subcategory. Typing narrows that down, the closest name
 * first, and a name that isn't saved gets its own "Add" line under a divider,
 * so a second spelling of a saved one is a choice and not an accident. Nothing
 * is enforced: text left without a choice stays, as a closed list can't keep up
 * with what people buy.
 *
 * A new name close to a saved one, which is mostly the scan's own, gets a note
 * with a one-tap fix, unless it was picked with "Add". It never blocks Save. It
 * isn't held back while the field is in use: the open list covers it, and
 * appearing as the field is left would move whatever is being clicked.
 */
export function ProductTypeInput({
	index,
	value,
	printedName,
	saved,
	onChange,
	onSettled,
}: ProductTypeInputProps) {
	const id = `item-${index}-productType`;
	const input = useRef<HTMLInputElement>(null);
	// Whether the text was typed since the list opened. Until then it is the
	// name already chosen, and narrowing the list to it would hide the others.
	const [searching, setSearching] = useState(false);
	const [added, setAdded] = useState<string | null>(null);
	// On only for the render after a keystroke. Left on, Base UI carries the
	// highlight over to the next text: "Peas", right for "Pea", would leave
	// "Peanuts" as what Enter picks for "Pean".
	const [justTyped, setJustTyped] = useState(false);
	useEffect(() => {
		if (justTyped) setJustTyped(false);
	}, [justTyped]);
	const open = useRef(false);
	const highlighted = useRef(false);
	// Typed since a name was last settled on. "Milk" on the way to "Milk
	// chocolate" is a product too, so nothing follows from a name until it is
	// finished.
	const unsettled = useRef(false);

	const search =
		searching && value.trim() !== "" ? searchProductTypes(value, saved) : null;
	const names = search?.names ?? [...saved].sort((a, b) => a.localeCompare(b));
	const choices: Choice[] = names.map((name) => ({ name, isNew: false }));
	if (search?.add) choices.push({ name: search.add, isNew: true });
	const current = search ? undefined : savedProductType(value, saved);

	const close =
		value === added
			? undefined
			: closeProductType(value.trim() || printedName, saved);

	return (
		<div className="flex flex-col gap-2">
			<label htmlFor={id} className="text-sm font-medium text-base-content/70">
				Product type
			</label>
			<Autocomplete.Root
				items={choices}
				filter={null}
				itemToStringValue={(choice: Choice) => choice.name}
				value={value}
				onValueChange={(next, details) => {
					// Base UI empties the field on Escape; that would drop the name.
					if (details.reason === "escape-key") {
						details.cancel();
						return;
					}
					const typed = details.reason === "input-change";
					setSearching(typed);
					setJustTyped(typed);
					onChange(next);
					unsettled.current = typed;
					if (!typed) onSettled(next);
				}}
				onOpenChange={(next, details) => {
					open.current = next;
					if (next) setSearching(details.reason === "input-change");
				}}
				onItemHighlighted={(choice) => {
					highlighted.current = choice !== undefined;
				}}
				openOnInputClick
				autoHighlight={justTyped && search?.sure === true}
			>
				{/* Left blank, Save files the item under its own name
				    (`fileItem`), so the placeholder shows that name. */}
				<ComboboxInput
					ref={input}
					id={id}
					autoComplete="off"
					placeholder={printedName}
					aria-describedby={close ? `${id}-note` : undefined}
					onBlur={() => {
						if (!unsettled.current) return;
						unsettled.current = false;
						onSettled(value);
					}}
					onKeyDown={(event) => {
						// Enter with nothing highlighted keeps the text. It would
						// otherwise submit the form, saving the receipt.
						if (event.key === "Enter" && open.current && !highlighted.current)
							event.preventDefault();
					}}
				/>
				<Autocomplete.Portal>
					<Autocomplete.Positioner
						sideOffset={2}
						className="w-(--anchor-width)"
					>
						<Autocomplete.Popup data-product-types className={COMBOBOX_POPUP}>
							<Autocomplete.Empty className="px-3 text-xs text-base-content/50">
								<span className="block py-2">
									{saved.length === 0
										? "No product types saved for this subcategory yet"
										: "No matches"}
								</span>
							</Autocomplete.Empty>
							<Autocomplete.List className="group/list">
								{(choice: Choice) => {
									const isCurrent = !choice.isNew && choice.name === current;
									return (
										<div key={`${choice.isNew}:${choice.name}`}>
											{choice.isNew && names.length > 0 && (
												<div aria-hidden className="my-1 h-px bg-hairline" />
											)}
											<Autocomplete.Item
												ref={isCurrent ? scrollToCurrent : undefined}
												value={choice}
												onClick={
													choice.isNew ? () => setAdded(choice.name) : undefined
												}
												className={`break-words ${COMBOBOX_OPTION} ${
													isCurrent
														? "group-not-has-data-highlighted/list:bg-primary/10 group-not-has-data-highlighted/list:text-primary"
														: ""
												}`}
											>
												{choice.isNew ? `Add “${choice.name}”` : choice.name}
											</Autocomplete.Item>
										</div>
									);
								}}
							</Autocomplete.List>
						</Autocomplete.Popup>
					</Autocomplete.Positioner>
				</Autocomplete.Portal>
			</Autocomplete.Root>
			{close && (
				<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
					<span
						id={`${id}-note`}
						className="text-pretty text-xs text-base-content/70"
					>
						New product type, close to {close}
					</span>
					<button
						type="button"
						aria-label={`Use ${close} as the product type of item ${index + 1}`}
						className="text-link focus-ring text-xs"
						onClick={(event) => {
							onChange(close);
							onSettled(close);
							// This button goes away. From the keyboard, focus moves to
							// the field; a tap would bring up the phone's keyboard.
							if (event.detail === 0) input.current?.focus();
						}}
					>
						Use {close}
					</button>
				</div>
			)}
		</div>
	);
}
