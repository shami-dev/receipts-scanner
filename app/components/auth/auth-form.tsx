import {
	type ReactNode,
	type SubmitEvent,
	useEffect,
	useRef,
	useState,
} from "react";
import { Form, Link, useNavigation } from "react-router";
import {
	AUTH_FIELDS,
	type AuthAnswer,
	type AuthField,
	type AuthFormKind,
	findFieldErrors,
} from "~/lib/auth-fields";
import { useAuthPages } from "./auth-pages";
import { AUTH_BUTTON } from "./auth-paper";
import { TextField } from "./field";
import { PasswordField } from "./password-field";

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

/** What a form shows: an answer, less what was put right since. */
export function withoutField(answer: AuthAnswer, field: AuthField): AuthAnswer {
	const { [field]: _, ...fields } = answer.fields ?? {};
	return { fields };
}

/**
 * Which field takes the cursor after an answer. Either of a wrong pair can be
 * the wrong one; it is the password more often, and it can't be read.
 */
export function fieldToFocus(
	kind: AuthFormKind,
	{ fields, isWrongPair }: AuthAnswer,
): AuthField | null {
	if (isWrongPair) return "password";
	return AUTH_FIELDS[kind].find((field) => fields?.[field]) ?? null;
}

function focusField(form: HTMLFormElement | null, field: AuthField | null) {
	const input = field && form?.elements.namedItem(field);
	if (!(input instanceof HTMLInputElement)) return;
	input.focus();
	if (field === "password") input.select();
}

/**
 * The form of an account page. It says what is missing before anything is
 * sent, and shows the action's answer: over the fields, or under the one it is
 * about. What was typed stays while the page does, and a field's error goes as it is corrected.
 */
export function AuthForm({
	kind,
	answer,
	button,
	pendingButton,
	token,
	children,
}: {
	kind: AuthFormKind;
	/** The action's data, after an attempt that didn't go through. */
	answer: AuthAnswer | undefined;
	button: string;
	/** What the button says while the form is on its way. */
	pendingButton: string;
	/** What an emailed link gave the right to. */
	token?: string;
	/** Between the fields and the button. */
	children?: ReactNode;
}) {
	const formRef = useRef<HTMLFormElement>(null);
	const { email, onEmail } = useAuthPages();
	const isPending = useAuthPending();
	// What changed since the last answer. A new answer is a new object, even if
	// it says the same, and takes its place.
	const [since, setSince] = useState<{
		answer: AuthAnswer | undefined;
		shown: AuthAnswer;
	}>({ answer: undefined, shown: {} });
	const shown = since.answer === answer ? since.shown : (answer ?? {});
	const show = (next: AuthAnswer) => setSince({ answer, shown: next });

	useEffect(() => {
		if (answer) focusField(formRef.current, fieldToFocus(kind, answer));
	}, [answer, kind]);

	// Typed before the page's code was there, for the next page to start with.
	useEffect(() => {
		const input = formRef.current?.elements.namedItem("email");
		if (input instanceof HTMLInputElement && input.value) onEmail(input.value);
	}, [onEmail]);

	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		if (isPending) return event.preventDefault();
		const form = event.currentTarget;
		const fields = findFieldErrors(kind, new FormData(form));
		show(fields ? { fields } : {});
		if (!fields) return;
		event.preventDefault();
		focusField(form, fieldToFocus(kind, { fields }));
	};

	const input = (event: { target: EventTarget }) => {
		if (!(event.target instanceof HTMLInputElement)) return;
		const { name } = event.target;
		const field = AUTH_FIELDS[kind].find((each) => each === name);
		if (!field) return;
		if (field === "email") onEmail(event.target.value);
		if (shown.error || shown.fields?.[field]) show(withoutField(shown, field));
	};

	const stateOf = (field: AuthField) => ({
		error: shown.fields?.[field],
		isMarked: Boolean(shown.fields?.[field] ?? shown.isWrongPair),
	});

	const fieldFor: Record<AuthField, ReactNode> = {
		name: (
			<TextField
				key="name"
				id="name"
				label="Name"
				type="text"
				autoComplete="name"
				autoCapitalize="words"
				{...stateOf("name")}
			/>
		),
		email: (
			<TextField
				key="email"
				id="email"
				label="Email"
				type="email"
				autoComplete={kind === "login" ? "username" : "email"}
				autoCapitalize="none"
				defaultValue={email}
				{...stateOf("email")}
				error={
					shown.hasAccount ? (
						<>
							{shown.fields?.email}
							<Link to="/login" className="pass-way">
								Sign in
							</Link>
						</>
					) : (
						shown.fields?.email
					)
				}
			/>
		),
		password: (
			<PasswordField
				key="password"
				label={kind === "reset" ? "New password" : "Password"}
				isNew={kind !== "login"}
				isPending={isPending}
				{...stateOf("password")}
			/>
		),
	};

	return (
		<Form
			ref={formRef}
			method="post"
			noValidate
			onSubmit={submit}
			onInput={input}
		>
			<AuthAlert
				fieldError={AUTH_FIELDS[kind]
					.map((field) => shown.fields?.[field])
					.find(Boolean)}
			>
				{!isPending && shown.error}
			</AuthAlert>
			{token !== undefined && (
				<input type="hidden" name="token" value={token} />
			)}
			{AUTH_FIELDS[kind].map((field) => fieldFor[field])}
			{children}
			<button
				type="submit"
				aria-busy={isPending || undefined}
				className={`btn ${AUTH_BUTTON} ${isPending ? "cursor-progress opacity-70" : ""}`}
			>
				{isPending ? pendingButton : button}
			</button>
		</Form>
	);
}

/**
 * What is wrong with the attempt as a whole. The region stays when it is empty:
 * it has to exist before its text does, or some screen readers never say it.
 * Assertive, because focus moves to a field at the same moment and would cut a
 * polite one short. A field's own error is under the field, and said here too:
 * sent with Enter, the cursor is in that field already, and nothing would be.
 */
export function AuthAlert({
	fieldError,
	children,
}: {
	fieldError?: string;
	children: ReactNode;
}) {
	return (
		<div role="alert">
			{fieldError && <p className="sr-only">{fieldError}</p>}
			{children && (
				<p className="pass-alert">
					<span aria-hidden className="bang">
						!
					</span>
					{children}
				</p>
			)}
		</div>
	);
}
