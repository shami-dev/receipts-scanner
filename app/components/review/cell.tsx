import type { InputHTMLAttributes, KeyboardEvent, ReactNode } from "react";

/**
 * A field with its label inside, for the forms in the open receipt's rows. The
 * field itself is the whole cell, so all of it can be tapped (`styles/review.css`).
 */
export function Cell({
	label,
	htmlFor,
	isWide = false,
	isFigures = false,
	children,
}: {
	label: string;
	htmlFor: string;
	/** Across both columns. */
	isWide?: boolean;
	/** In the receipt's own type: amounts, sizes and what was printed. */
	isFigures?: boolean;
	children: ReactNode;
}) {
	return (
		<div
			className={`cell ${isWide ? "col-span-full" : ""}`}
			data-figures={isFigures || undefined}
		>
			<label htmlFor={htmlFor}>{label}</label>
			{children}
		</div>
	);
}

interface TextCellProps
	extends Omit<
		InputHTMLAttributes<HTMLInputElement>,
		"id" | "className" | "onChange"
	> {
	id: string;
	label: string;
	isWide?: boolean;
	isFigures?: boolean;
	onChange: (value: string) => void;
}

export function TextCell({
	label,
	isWide,
	isFigures,
	onChange,
	...input
}: TextCellProps) {
	return (
		<Cell
			label={label}
			htmlFor={input.id}
			isWide={isWide}
			isFigures={isFigures}
		>
			<input
				type="text"
				autoComplete="off"
				{...input}
				className="cell-input"
				onChange={(event) => onChange(event.target.value)}
			/>
		</Cell>
	);
}

/** Said under the fields it is about, across both columns. */
export function CellNote({
	id,
	children,
}: {
	id?: string;
	children: ReactNode;
}) {
	return (
		<p
			id={id}
			className="col-span-full flex flex-wrap items-baseline justify-between gap-x-4 px-2 pb-1 text-pretty text-sm"
		>
			{children}
		</p>
	);
}

/** A small thing to do beside a note, underlined, and tall enough for a thumb. */
export const NOTE_BUTTON =
	"focus-ring relative font-medium text-ink underline underline-offset-3 before:absolute before:-inset-x-2 before:-inset-y-3 hover:decoration-2";

/**
 * Enter in a field is done with the row, like the button at its foot. Not when
 * a list over the field took it, which picks from the list.
 */
export function enterCloses(event: KeyboardEvent, close: () => void) {
	if (event.key !== "Enter" || event.defaultPrevented) return;
	if (!(event.target instanceof HTMLInputElement)) return;
	event.preventDefault();
	close();
}
