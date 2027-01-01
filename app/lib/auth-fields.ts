/**
 * What the four account forms ask for and what they say when it isn't right.
 * The forms check it before sending and the actions check it again, so both
 * say the same.
 */

export type AuthField = "name" | "email" | "password";

/** Each form with its fields, in the order they are shown. */
export const AUTH_FIELDS = {
	login: ["email", "password"],
	register: ["name", "email", "password"],
	forgot: ["email"],
	reset: ["password"],
} as const satisfies Record<string, readonly AuthField[]>;

export type AuthFormKind = keyof typeof AUTH_FIELDS;

/** Better Auth's own limits, which no form sets differently. */
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

export type FieldErrors = Partial<Record<AuthField, string>>;

/** What an account form's action answers when the attempt didn't go through. */
export type AuthAnswer = {
	/** Said over the fields: it isn't about one of them. */
	error?: string;
	/** Said under the field it is about. */
	fields?: FieldErrors;
	/** The email and the password don't belong together: both are marked. */
	isWrongPair?: boolean;
	/** The email has an account, so the way to sign in is offered beside it. */
	hasAccount?: boolean;
};

/**
 * What was typed in a field. Spaces around a name or an email are slips of a
 * keyboard; in a password they count.
 */
export function readAuthField(formData: FormData, field: AuthField): string {
	const value = formData.get(field);
	if (typeof value !== "string") return "";
	return field === "password" ? value : value.trim();
}

/** What is wrong with a form, field by field, or `null` when it can be sent. */
export function findFieldErrors(
	kind: AuthFormKind,
	formData: FormData,
): FieldErrors | null {
	const errors: FieldErrors = {};
	for (const field of AUTH_FIELDS[kind]) {
		const error = findError(kind, field, readAuthField(formData, field));
		if (error) errors[field] = error;
	}
	return Object.keys(errors).length > 0 ? errors : null;
}

/** Also said when Better Auth, which is stricter, turns an email down. */
export const EMAIL_ERROR = "Enter a full email address, like you@example.com";

function findError(
	kind: AuthFormKind,
	field: AuthField,
	value: string,
): string | null {
	switch (field) {
		case "name":
			return value ? null : "Enter your name";
		case "email":
			if (!value) return "Enter your email";
			return /^\S+@\S+\.\S+$/.test(value) ? null : EMAIL_ERROR;
		case "password":
			// Any password may be tried to sign in with: the account knows.
			if (kind === "login") return value ? null : "Enter your password";
			if (!value) return "Enter a password";
			if (value.length < MIN_PASSWORD_LENGTH) {
				return `Use at least ${MIN_PASSWORD_LENGTH} characters`;
			}
			return value.length > MAX_PASSWORD_LENGTH
				? `Use at most ${MAX_PASSWORD_LENGTH} characters`
				: null;
	}
}
