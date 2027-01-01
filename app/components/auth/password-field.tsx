import { useEffect, useRef, useState } from "react";
import { CheckLine } from "~/components/line-icons";
import { Barcode } from "~/components/site/barcode";
import { MIN_PASSWORD_LENGTH } from "~/lib/auth-fields";
import { FieldError, type FieldState } from "./field";

/**
 * A password, with a button that shows it. Under a new one a barcode fills up
 * until it is long enough.
 */
export function PasswordField({
	label,
	isNew,
	isPending,
	error,
	isMarked,
}: {
	label: string;
	isNew: boolean;
	/** On its way, and covered again: browsers offer to save only what is. */
	isPending: boolean;
} & FieldState) {
	const [isShown, setIsShown] = useState(false);
	const [length, setLength] = useState(0);
	const inputRef = useRef<HTMLInputElement>(null);
	// What was filled in before the page's code was there.
	useEffect(() => setLength(inputRef.current?.value.length ?? 0), []);

	const isLongEnough = length >= MIN_PASSWORD_LENGTH;
	const hasNote = isNew || error !== undefined;
	return (
		<div className="pass-field">
			<label htmlFor="password">{label}</label>
			<div className="relative">
				<input
					ref={inputRef}
					id="password"
					name="password"
					type={isShown && !isPending ? "text" : "password"}
					autoComplete={isNew ? "new-password" : "current-password"}
					autoCapitalize="none"
					autoCorrect="off"
					spellCheck={false}
					aria-invalid={isMarked || undefined}
					aria-describedby={hasNote ? "password-note" : undefined}
					onInput={(event) => setLength(event.currentTarget.value.length)}
					className="pass-input pr-18"
				/>
				<button
					type="button"
					aria-label={isShown ? "Hide password" : "Show password"}
					onClick={() => setIsShown(!isShown)}
					className="press-ink absolute top-[3px] right-[3px] h-11 min-w-15 cursor-pointer rounded-key px-2 font-medium text-ink"
				>
					{isShown ? "Hide" : "Show"}
				</button>
			</div>
			{isNew && (
				<Barcode
					count={48}
					filled={Math.min(1, length / MIN_PASSWORD_LENGTH)}
					className="pass-meter"
				/>
			)}
			{error !== undefined ? (
				<FieldError id="password-note">{error}</FieldError>
			) : (
				isNew && (
					<p
						id="password-note"
						className={`pass-note ${isLongEnough ? "font-medium text-ink" : ""}`}
					>
						{isLongEnough && <CheckLine className="size-4 shrink-0" />}
						{isLongEnough
							? "Long enough"
							: `At least ${MIN_PASSWORD_LENGTH} characters`}
					</p>
				)
			)}
		</div>
	);
}
