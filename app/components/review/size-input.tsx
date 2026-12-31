import { Autocomplete } from "@base-ui/react/autocomplete";
import { useState } from "react";

interface SizeInputProps {
	id: string;
	value: string;
	/** Sizes to pick from, e.g. "180 g" while the text is just "180". */
	suggestions: readonly string[];
	onChange: (value: string) => void;
	onFocus: () => void;
	onBlur: () => void;
	invalid: boolean;
	/** The id of the note under the field. */
	describedBy?: string;
	placeholder?: string;
	/** The field's own look, in place of the old form's. */
	className?: string;
}

/**
 * The Size field: a plain text input that offers units once a number has been
 * typed without one. It has no caret like `Combobox` does, as there is no list
 * to open before that.
 */
export function SizeInput({
	id,
	value,
	suggestions,
	onChange,
	onFocus,
	onBlur,
	invalid,
	describedBy,
	placeholder,
	className = "input input-bordered input-sm w-full font-mono",
}: SizeInputProps) {
	const [open, setOpen] = useState(false);
	return (
		<Autocomplete.Root
			items={suggestions}
			filter={null}
			value={value}
			// Base UI empties the field on Escape; here that would drop a weight.
			onValueChange={(next, details) => {
				if (details.reason === "escape-key") details.cancel();
				else onChange(next);
			}}
			open={open && suggestions.length > 0}
			onOpenChange={setOpen}
			openOnInputClick
			autoHighlight
		>
			<Autocomplete.Input
				id={id}
				autoComplete="off"
				placeholder={placeholder}
				className={className}
				onFocus={onFocus}
				onBlur={onBlur}
				aria-invalid={invalid || undefined}
				aria-describedby={describedBy}
			/>
			<Autocomplete.Portal>
				<Autocomplete.Positioner sideOffset={2} className="w-(--anchor-width)">
					<Autocomplete.Popup className="rounded-box border border-hairline bg-base-100 py-1 shadow-lg">
						<Autocomplete.List>
							{(size: string) => (
								<Autocomplete.Item
									key={size}
									value={size}
									className="cursor-pointer px-3 py-2 text-sm data-highlighted:bg-primary/10 data-highlighted:text-primary-ink"
								>
									{size}
								</Autocomplete.Item>
							)}
						</Autocomplete.List>
					</Autocomplete.Popup>
				</Autocomplete.Positioner>
			</Autocomplete.Portal>
		</Autocomplete.Root>
	);
}
