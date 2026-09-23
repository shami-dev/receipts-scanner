import { Autocomplete } from "@base-ui/react/autocomplete";
import { CaretDownIcon, XIcon } from "~/components/icons";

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
 * panel could be — this component is meant to have many simultaneous
 * instances on one page (one per line item).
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
}: ComboboxProps) {
	return (
		<Autocomplete.Root
			items={options}
			value={value}
			onValueChange={onChange}
			openOnInputClick
		>
			<Autocomplete.InputGroup className="relative">
				<Autocomplete.Input
					id={id}
					placeholder={placeholder}
					required={required}
					aria-required={required}
					className={`input input-sm w-full pr-20 ${
						tone === "warning"
							? "input-warning"
							: tone === "info"
								? "input-info"
								: "input-bordered"
					}`}
				/>
				{/* `Trigger` stays last: it's the one always visible, and the row
				    is right-anchored with no `width`, so it must be the final
				    flex child to stay flush with the input's edge whether or not
				    `Clear` is mounted beside it. */}
				<div className="-translate-y-1/2 absolute top-1/2 right-1 flex items-center gap-1">
					<Autocomplete.Clear
						aria-label="Clear"
						className="flex h-7 w-7 cursor-pointer items-center justify-center text-base-content/50 hover:text-base-content"
					>
						<XIcon aria-hidden className="h-3 w-3" />
					</Autocomplete.Clear>
					<Autocomplete.Trigger
						aria-label="Show suggestions"
						className="flex h-7 w-7 cursor-pointer items-center justify-center text-base-content/50"
					>
						<CaretDownIcon aria-hidden className="h-3 w-3" />
					</Autocomplete.Trigger>
				</div>
			</Autocomplete.InputGroup>
			<Autocomplete.Portal>
				<Autocomplete.Positioner sideOffset={2} className="w-(--anchor-width)">
					<Autocomplete.Popup className="max-h-64 overflow-y-auto rounded-box border border-hairline bg-base-100 py-1 shadow-lg">
						<Autocomplete.Empty className="px-3 py-2 text-xs text-base-content/50">
							{emptyMessage ?? "No matches"}
						</Autocomplete.Empty>
						<Autocomplete.List>
							{(option: string) => (
								<Autocomplete.Item
									key={option}
									value={option}
									className="cursor-pointer px-3 py-2 text-sm data-highlighted:bg-primary/10 data-highlighted:text-primary"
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
