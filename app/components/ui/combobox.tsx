import { Autocomplete } from "@base-ui/react/autocomplete";
import type { ComponentProps } from "react";
import { CrossLine } from "~/components/line-icons";

interface ComboboxProps {
	id: string;
	value: string;
	options: readonly string[];
	onChange: (value: string) => void;
	placeholder?: string;
	/** Shown in the panel when nothing matches what's typed. */
	emptyMessage?: string;
	required?: boolean;
}

/** The list and one line of it. How tall each gets is the caller's to say. */
export const COMBOBOX_POPUP =
	"overflow-y-auto rounded-key border border-rule bg-card py-1 shadow-lg";
export const COMBOBOX_OPTION =
	"cursor-pointer px-3 text-sm data-highlighted:bg-primary/10 data-highlighted:text-primary-ink";

/**
 * The text field with its Clear button, inside an `Autocomplete.Root` and a
 * `Cell`, which has the label in the field. Shared with `ProductInput`, whose
 * list is its own. It has no arrow: the list comes up with the first tap.
 */
export function ComboboxInput({
	clearLabel = "Clear",
	...props
}: Omit<ComponentProps<typeof Autocomplete.Input>, "className"> & {
	clearLabel?: string;
}) {
	return (
		<>
			<Autocomplete.Input {...props} className="cell-input pr-11" />
			<Autocomplete.Clear
				aria-label={clearLabel}
				className="press-ink absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-key"
			>
				<CrossLine className="size-4 opacity-60" />
			</Autocomplete.Clear>
		</>
	);
}

/**
 * A text input with a visible, filterable suggestion list that still accepts
 * free text — the fix for a plain `<input list>` + `<datalist>`'s biggest
 * problem: no visible "there's a list here" affordance, so a reviewer who
 * doesn't remember the vocabulary has to guess instead of browsing it.
 *
 * Built on Base UI's `Autocomplete` (not its `Combobox`, which restricts
 * input to picking from the list) — free text plus optional suggestions is
 * Autocomplete's documented purpose, so filtering, open/close, Escape,
 * click-outside and keyboard nav all come from the library rather than being
 * hand-rolled. `Autocomplete.Popup` renders through a portal, so it can't be
 * clipped by a scrolling ancestor the way a hand-rolled `absolute`-positioned
 * panel could be.
 */
export function Combobox({
	id,
	value,
	options,
	onChange,
	placeholder,
	emptyMessage,
	required,
}: ComboboxProps) {
	return (
		<Autocomplete.Root
			items={options}
			value={value}
			onValueChange={onChange}
			openOnInputClick
		>
			<ComboboxInput
				id={id}
				placeholder={placeholder}
				required={required}
				aria-required={required}
			/>
			<Autocomplete.Portal>
				<Autocomplete.Positioner sideOffset={2} className="w-(--anchor-width)">
					<Autocomplete.Popup className={`max-h-64 ${COMBOBOX_POPUP}`}>
						<Autocomplete.Empty className="px-3 py-2 text-sm">
							{emptyMessage ?? "No matches"}
						</Autocomplete.Empty>
						<Autocomplete.List>
							{(option: string) => (
								<Autocomplete.Item
									key={option}
									value={option}
									className={`py-2 ${COMBOBOX_OPTION}`}
								>
									{option}
								</Autocomplete.Item>
							)}
						</Autocomplete.List>
					</Autocomplete.Popup>
				</Autocomplete.Positioner>
			</Autocomplete.Portal>
		</Autocomplete.Root>
	);
}
