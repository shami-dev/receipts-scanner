import { type ReactNode, useEffect, useRef } from "react";
import { Form, useNavigation } from "react-router";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";

/** What the account forms' actions return when an attempt fails. */
export interface AuthActionResult {
	error?: string;
}

const NO_FIELDS: readonly string[] = [];

/**
 * True from submit until the action and, on success, the redirect's loaders
 * have settled ("loading" too: a successful attempt keeps the button busy
 * until the next page is ready). It has to cover the redirect, or the previous
 * attempt's error would flash back while a successful one finishes.
 */
export function useAuthPending(): boolean {
	const navigation = useNavigation();
	return navigation.state !== "idle" && navigation.formMethod === "POST";
}

/**
 * Whether `result` is an action result this form hasn't reacted to yet, and a
 * failure. React Router hands back a new object for every action result, so a
 * second identical error is still a new result — the text can't tell them
 * apart, the object can. Keying on the object (not on `pending` flipping) also
 * means a stale error never counts again when a submission is abandoned for
 * another page.
 */
export function isNewFailure(
	result: AuthActionResult | undefined,
	lastHandled: AuthActionResult | undefined,
	pending: boolean,
): boolean {
	return !pending && Boolean(result?.error) && result !== lastHandled;
}

/**
 * The action's error, gone while the next attempt is in flight. Without that,
 * a second identical failure re-renders the banner unchanged: nothing on
 * screen moves. Unmounting it makes the next result appear fresh.
 *
 * The `role="alert"` region stays mounted and only its content comes and goes:
 * a live region has to exist before its text does, or some screen readers
 * never announce it. Assertive, because focus moves to a field in the same
 * commit and would cut a polite announcement short. `empty:hidden` keeps the
 * empty region out of the form's spacing.
 */
export function AuthFormError({
	error,
	pending,
}: {
	error: string | undefined;
	pending: boolean;
}) {
	return (
		<div role="alert" className="empty:hidden">
			{error && !pending && (
				<Banner
					as="div"
					tone="danger"
					icon={<XCircleIcon aria-hidden className="h-5 w-5" />}
					title={error}
					className="w-fit max-w-full"
				/>
			)}
		</div>
	);
}

interface AuthFormProps {
	/** The action's data: `{ error }` after a failed attempt. */
	result: AuthActionResult | undefined;
	/** True from submit until the action (and any redirect's loaders) settle. */
	pending: boolean;
	/** Fields emptied after a failed attempt — passwords, never the email. */
	clearFields?: readonly string[];
	/** The field that takes the cursor after a failed attempt. */
	focusField: string;
	children: ReactNode;
}

/**
 * The form shell shared by sign in, create account, forgot password and reset
 * password: shows the action error (see `AuthFormError`), and after a failed
 * attempt empties `clearFields` and puts the cursor in `focusField`.
 */
export function AuthForm({
	result,
	pending,
	clearFields = NO_FIELDS,
	focusField,
	children,
}: AuthFormProps) {
	const formRef = useRef<HTMLFormElement>(null);
	// Starts as the result already on screen at mount, so only a result that
	// arrives afterwards counts.
	const lastHandled = useRef(result);

	// The fields are uncontrolled, so a failed attempt leaves whatever was typed
	// in them; clear and focus them by name rather than lifting them into state.
	// Everything else (the email, the name) stays as typed.
	useEffect(() => {
		if (!isNewFailure(result, lastHandled.current, pending)) return;
		lastHandled.current = result;
		const form = formRef.current;
		if (!form) return;
		for (const name of clearFields) {
			const field = form.elements.namedItem(name);
			if (field instanceof HTMLInputElement) field.value = "";
		}
		const target = form.elements.namedItem(focusField);
		if (target instanceof HTMLInputElement) target.focus();
	}, [result, pending, clearFields, focusField]);

	return (
		<Form ref={formRef} method="post" className="space-y-4">
			<AuthFormError error={result?.error} pending={pending} />
			{children}
		</Form>
	);
}
