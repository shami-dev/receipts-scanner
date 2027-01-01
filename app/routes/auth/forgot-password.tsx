import { data, Form } from "react-router";
import letter from "~/assets/pictures/letter.svg";
import {
	AuthAlert,
	AuthForm,
	useAuthPending,
} from "~/components/auth/auth-form";
import { AuthPaper, BackToSignIn } from "~/components/auth/auth-paper";
import { CheckLine } from "~/components/line-icons";
import { auth, withResetOrigin } from "~/lib/auth.server";
import { readAuthRefusal } from "~/lib/auth-error.server";
import {
	type AuthAnswer,
	findFieldErrors,
	readAuthField,
} from "~/lib/auth-fields";
import {
	authRateLimitMessage,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";
import { isDemoEmail } from "~/lib/demo.server";
import { resetOrigin } from "~/lib/env.server";
import { readFormData } from "~/lib/form-data.server";
import { RESET_PASSWORD_PATH } from "~/lib/reset-link";

import type { Route } from "./+types/forgot-password";

export function meta() {
	return [{ title: "Forgot your password? · Receipts Scanner" }];
}

/** With `sentTo`, the page says that an email is on its way. */
type Answer = AuthAnswer & {
	sentTo?: string;
	/** Asked for a second time, from the page that says so. */
	isAgain?: boolean;
};

export async function action({ request }: Route.ActionArgs) {
	const formData = await readFormData(request);
	const fields = findFieldErrors("forgot", formData);
	if (fields) return data<Answer>({ fields }, { status: 400 });
	const email = readAuthField(formData, "email");
	const isAgain = formData.has("again");
	const sent: Answer = { sentTo: email, isAgain };
	// A second request that fails keeps the page that it was made from.
	const fail = (answer: AuthAnswer, status: number) =>
		data<Answer>(isAgain ? { ...answer, sentTo: email } : answer, { status });

	const attempt = await consumeAuthAttempt(request, "password_reset", email);
	if (!attempt.allowed) {
		return fail({ error: authRateLimitMessage(attempt) }, 429);
	}

	// Nobody can own the sample account; the usual answer, with nothing sent.
	if (isDemoEmail(email)) return data<Answer>(sent);

	// Same answer whether or not an account exists, so a deployment with no
	// trustworthy origin logs it and sends nothing rather than telling the
	// visitor.
	const origin = resetOrigin(request);
	if (!origin) {
		console.error(
			"Password reset not sent: set BETTER_AUTH_URL to this deployment's origin.",
		);
		return data<Answer>(sent);
	}

	try {
		await withResetOrigin(origin, () =>
			auth.api.requestPasswordReset({
				body: { email, redirectTo: RESET_PASSWORD_PATH },
				headers: request.headers,
			}),
		);
	} catch (error) {
		const refusal = readAuthRefusal(
			error,
			"Couldn't send the link. Try again in a moment.",
		);
		if (refusal) return fail(refusal.answer, 400);
		throw error;
	}

	return data<Answer>(sent);
}

export default function ForgotPassword({ actionData }: Route.ComponentProps) {
	if (actionData?.sentTo) {
		return <LinkSent key="sent" {...actionData} sentTo={actionData.sentTo} />;
	}
	return (
		<AuthPaper
			key="ask"
			title="Forgot your password?"
			note="We’ll email you a link to set a new one."
		>
			<AuthForm
				kind="forgot"
				answer={actionData}
				button="Email me a link"
				pendingButton="Sending…"
			/>
			<BackToSignIn />
		</AuthPaper>
	);
}

/** The same whether or not the email has an account. */
function LinkSent({ sentTo, error, isAgain }: Answer & { sentTo: string }) {
	const isPending = useAuthPending();
	return (
		<AuthPaper
			title="Check your email"
			note={`If ${sentTo} has an account, a link is on its way.`}
			picture={letter}
			hasBarcode={false}
		>
			<Form
				method="post"
				onSubmit={(event) => {
					if (isPending) event.preventDefault();
				}}
			>
				<input type="hidden" name="email" value={sentTo} />
				<input type="hidden" name="again" value="1" />
				<AuthAlert>{!isPending && error}</AuthAlert>
				<button
					type="submit"
					aria-busy={isPending || undefined}
					className={`btn btn-block focus-ring mt-5 h-[50px] rounded-key border-rule bg-transparent font-semibold text-base text-ink ${isPending ? "cursor-progress opacity-70" : ""}`}
				>
					{isPending ? "Sending…" : "Send it again"}
				</button>
				<output className="pass-note justify-center">
					{!isPending && isAgain && (
						<>
							<CheckLine className="size-4" />
							Sent again
						</>
					)}
				</output>
			</Form>
			<BackToSignIn />
		</AuthPaper>
	);
}
