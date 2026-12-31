import { isAPIError } from "better-auth/api";
import { data, redirect } from "react-router";
import { deleteAccount } from "~/lib/account-deletion.server";
import { auth } from "~/lib/auth.server";
import {
	authRateLimitedResponse,
	consumeAuthAttempt,
} from "~/lib/auth-rate-limit.server";
import { withDemoEnded } from "~/lib/demo.server";
import { describeError } from "~/lib/describe-error";
import { flashHeaders } from "~/lib/flash.server";
import { readFormData } from "~/lib/form-data.server";
import { dropAllKeptDrafts } from "~/lib/kept-draft";
import { takePickedFiles } from "~/lib/picked-files";
import { requireUser } from "~/lib/require-user.server";
import { forgetAllUploadFiles } from "~/lib/saved-upload-files";

import type { Route } from "./+types/account.delete";

/** Where a deleted account lands, and how the browser tells that it worked. */
const ACCOUNT_GONE_PATH = "/";

/**
 * Deletes the signed-in account. Action only: the account menu's Delete my
 * account posts here. `requireUser` turns the demo away, as for every write.
 *
 * Asks for the password again, so a phone left unlocked isn't enough to wipe
 * an account, and counts attempts the way sign in does.
 */
export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);
	const password = (await readFormData(request)).get("password");
	if (typeof password !== "string" || !password) {
		return data({ error: "Enter your password" }, { status: 400 });
	}

	const attempt = await consumeAuthAttempt(
		request,
		"delete_account",
		user.email,
	);
	if (!attempt.allowed) return authRateLimitedResponse(attempt);

	try {
		await auth.api.verifyPassword({
			body: { password },
			headers: request.headers,
		});
	} catch (error) {
		if (!isAPIError(error)) throw error;
		// The session ended elsewhere; only its cached cookie was left, and with
		// it `/login` would send them straight back.
		if (error.statusCode === 401) {
			throw redirect("/login", { headers: await expiredSession(request) });
		}
		return data(
			{
				error:
					"That password isn't right. Try again, or sign out to reset it first.",
			},
			{ status: 400 },
		);
	}

	try {
		await deleteAccount(user.id);
	} catch (error) {
		console.error("Couldn't delete an account:", describeError(error));
		return data(
			{
				error:
					"Couldn't finish deleting your account. Some photos may already be gone. Try again.",
			},
			{ status: 500 },
		);
	}

	const headers = await expiredSession(request);
	const toast = await flashHeaders({
		tone: "neutral",
		picture: "accountClosed",
		title: "Account deleted",
		text: "Your receipts and photos are gone.",
	});
	for (const cookie of toast.getSetCookie()) {
		headers.append("Set-Cookie", cookie);
	}
	return redirect(ACCOUNT_GONE_PATH, { headers: await withDemoEnded(headers) });
}

/** Headers that expire the session's cookies, once its row is gone. */
async function expiredSession(request: Request): Promise<Headers> {
	const { headers } = await auth.api.signOut({
		headers: request.headers,
		returnHeaders: true,
	});
	return headers;
}

/**
 * Clears the unfinished work kept in this browser, as signing out does (see
 * `clientMiddleware` in `root.tsx`), but only once the account is gone: a
 * mistyped password must not cost anyone their edits.
 */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
	try {
		return await serverAction();
	} catch (answer) {
		// Only the redirect home means it's gone: an ended session redirects too,
		// to sign in, and nothing was deleted then.
		if (
			answer instanceof Response &&
			answer.headers.get("Location") === ACCOUNT_GONE_PATH
		) {
			dropAllKeptDrafts();
			void forgetAllUploadFiles();
			takePickedFiles();
		}
		throw answer;
	}
}
