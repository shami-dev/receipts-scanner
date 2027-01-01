import type { InputHTMLAttributes, ReactNode } from "react";

/** What a form knows about one of its fields. */
export type FieldState = {
	/** What is wrong with it. */
	error?: ReactNode;
	/** In red, with an error of its own or without. */
	isMarked: boolean;
};

export function TextField({
	label,
	error,
	isMarked,
	...input
}: {
	label: string;
	/** Also its name in the form. */
	id: string;
} & FieldState &
	InputHTMLAttributes<HTMLInputElement>) {
	const { id } = input;
	return (
		<div className="pass-field">
			<label htmlFor={id}>{label}</label>
			<input
				{...input}
				name={id}
				spellCheck={false}
				aria-invalid={isMarked || undefined}
				aria-describedby={error ? `${id}-note` : undefined}
				className="pass-input"
			/>
			{error && <FieldError id={`${id}-note`}>{error}</FieldError>}
		</div>
	);
}

export function FieldError({
	id,
	children,
}: {
	id: string;
	children: ReactNode;
}) {
	return (
		<p id={id} className="pass-note flex-wrap font-medium text-danger-ink">
			{children}
		</p>
	);
}
