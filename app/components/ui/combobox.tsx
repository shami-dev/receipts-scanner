import { Autocomplete } from "@base-ui/react/autocomplete";
import type { ComponentProps } from "react";
import { CaretDownIcon, XIcon } from "~/components/icons";
import { CrossLine } from "~/components/line-icons";

interface ComboboxProps {
	id: string;
	value: string;
	options: readonly string[];
	onChange: (value: string) => void;
	placeholder?: string;
	/** Maps to `input-warning` / `input-info` in place of `input-bordered` —
	 * the caller decides when the current value warrants it and which tone
	 * fits. Combobox has no taxonomy knowledge of its own. */
	tone?: "warning" | "info";
	/** Shown in the panel when nothing matches what's typed. */
	emptyMessage?: string;
	required?: boolean;
	/** Inside a `Cell`: see {@link ComboboxInput}. */
	isCell?: boolean;
}

/** The list and one line of it. How tall each gets is the caller's to say. */
export const COMBOBOX_POPUP =
	"overflow-y-auto rounded-box border border-hairline bg-base-100 py-1 shadow-lg";
export const COMBOBOX_OPTION =
	"cursor-pointer px-3 text-sm data-highlighted:bg-primary/10 data-highlighted:text-primary-ink";

/**
 * The text field with its Clear and caret buttons, inside an
 * `Autocomplete.Root`. Shared with `ProductInput`, whose list is its own.
 *
 * `isCell` gives it the look of a field with its label inside (`Cell`), which
 * has no caret: the list comes up with the first tap on it anyway.
 */
export function ComboboxInput({
	toneClass = "input-bordered",
	clearLabel = "Clear",
	triggerLabel = "Show suggestions",
	isCell = false,
	...props
}: Omit<ComponentProps<typeof Autocomplete.Input>, "className"> & {
	toneClass?: string;
	clearLabel?: string;
	triggerLabel?: string;
	isCell?: boolean;
}) {
	if (isCell) {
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
	return (
		<Autocomplete.InputGroup className="relative">
			<Autocomplete.Input
				{...props}
				className={`input input-sm w-full pr-20 ${toneClass}`}
			/>
			{/* `Trigger` stays last: it's the one always visible, and the row
			    is right-anchored with no `width`, so it must be the final
			    flex child to stay flush with the input's edge whether or not
			    `Clear` is mounted beside it. */}
			<div className="-translate-y-1/2 absolute top-1/2 right-1 flex items-center gap-1">
				<Autocomplete.Clear
					aria-label={clearLabel}
					className="flex h-7 w-7 cursor-pointer items-center justify-center text-base-content/50 hover:text-base-content"
				>
					<XIcon aria-hidden className="h-3 w-3" />
				</Autocomplete.Clear>
				<Autocomplete.Trigger
					aria-label={triggerLabel}
					className="flex h-7 w-7 cursor-pointer items-center justify-center text-base-content/50"
				>
					<CaretDownIcon aria-hidden className="h-3 w-3" />
				</Autocomplete.Trigger>
			</div>
		</Autocomplete.InputGroup>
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
	tone,
	emptyMessage,
	required,
	isCell,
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
				isCell={isCell}
				placeholder={placeholder}
				required={required}
				aria-required={required}
				toneClass={
					tone === "warning"
						? "input-warning"
						: tone === "info"
							? "input-info"
							: "input-bordered"
				}
			/>
			<Autocomplete.Portal>
				<Autocomplete.Positioner sideOffset={2} className="w-(--anchor-width)">
					<Autocomplete.Popup className={`max-h-64 ${COMBOBOX_POPUP}`}>
						<Autocomplete.Empty className="px-3 py-2 text-xs text-base-content/50">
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
