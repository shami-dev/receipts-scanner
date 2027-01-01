import { Link, redirect, useLocation } from "react-router";
import { AuthForm } from "~/components/auth/auth-form";
import {
	AUTH_BUTTON,
	AuthPaper,
	BackToSignIn,
} from "~/components/auth/auth-paper";
import { auth } from "~/lib/auth.server";
import { readAuthRefusal, refuse } from "~/lib/auth-error.server";
import { findFieldErrors, readAuthField } from "~/lib/auth-fields";
import { readFormData } from "~/lib/form-data.server";
import { RESET_PASSWORD_PATH } from "~/lib/reset-link";

import type { Route } from "./+types/reset-password";

/**
 * Which paper the address asks for. The link in the email is checked before it
 * lands here: with the token when it is good, else with an `error`.
 */
function readAddress(search: string) {
	const params = new URLSearchParams(search);
	if (params.has("done")) return { paper: "done" } as const;
	const token = params.get("token");
	return token && !params.has("error")
		? ({ paper: "form", token } as const)
		: ({ paper: "expired" } as const);
}

const TITLES = {
	form: "Set a new password",
	done: "Password changed",
	expired: "This link has expired",
} as const;

const EXPIRED = `${RESET_PASSWORD_PATH}?error=INVALID_TOKEN`;

export function meta({ location }: Route.MetaArgs) {
	const { paper } = readAddress(location.search);
	return [{ title: `${TITLES[paper]} · Receipts Scanner` }];
}

export async function action({ request }: Route.ActionArgs) {
	const formData = await readFormData(request);
	const fields = findFieldErrors("reset", formData);
	if (fields) return refuse({ fields }, 400);
	const token = formData.get("token");
	if (typeof token !== "string" || !token) return redirect(EXPIRED);

	try {
		await auth.api.resetPassword({
			body: { newPassword: readAuthField(formData, "password"), token },
			headers: request.headers,
		});
	} catch (error) {
		const refusal = readAuthRefusal(
			error,
			"Couldn't save your password. Try again in a moment.",
		);
		if (refusal?.code === "INVALID_TOKEN") return redirect(EXPIRED);
		if (refusal) return refuse(refusal.answer, 400);
		throw error;
	}

	return redirect(`${RESET_PASSWORD_PATH}?done=1`);
}

export default function ResetPassword({ actionData }: Route.ComponentProps) {
	const address = readAddress(useLocation().search);
	const title = TITLES[address.paper];

	switch (address.paper) {
		case "form":
			return (
				<AuthPaper key="form" title={title}>
					<AuthForm
						kind="reset"
						answer={actionData}
						button="Save password"
						pendingButton="Saving…"
						token={address.token}
					/>
					<BackToSignIn />
				</AuthPaper>
			);
		case "done":
			return (
				<AuthPaper key="done" title={title} note="Sign in with the new one.">
					<Link to="/login" className={`btn ${AUTH_BUTTON}`}>
						Sign in
					</Link>
				</AuthPaper>
			);
		case "expired":
			return (
				<AuthPaper
					key="expired"
					title={title}
					note="Links work once, for an hour. Get a new one by email."
				>
					<Link to="/forgot-password" className={`btn ${AUTH_BUTTON}`}>
						Email me a new link
					</Link>
					<BackToSignIn />
				</AuthPaper>
			);
	}
}
