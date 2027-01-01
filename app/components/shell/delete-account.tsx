import { useEffect, useId, useRef } from "react";
import { useFetcher } from "react-router";
import { ExportLine } from "~/components/line-icons";
import {
	PAPER_BUTTON_DANGER,
	PAPER_BUTTON_PLAIN,
	PAPER_ROW,
	PaperError,
	PaperHeading,
	PaperRowContent,
} from "~/components/shell/paper";
import type { MenuView } from "~/lib/app-menu";
import type { action } from "~/routes/account.delete";

/**
 * Asks once more, with the password, then deletes the account. On success the
 * action redirects to the home page. `onBusy` holds the menu open meanwhile, so
 * the answer has somewhere to show.
 */
export function DeleteAccount({
	onBusy,
	onShow,
}: {
	onBusy: (busy: boolean) => void;
	onShow: (view: MenuView) => void;
}) {
	const fetcher = useFetcher<typeof action>();
	const passwordRef = useRef<HTMLInputElement>(null);
	const passwordId = useId();
	const isDeleting = fetcher.state !== "idle";
	const result = fetcher.data;

	useEffect(() => {
		onBusy(isDeleting);
		return () => onBusy(false);
	}, [isDeleting, onBusy]);

	// Uncontrolled, like the auth forms' passwords: after a refusal, empty it and
	// put the cursor back. Keyed on the result object, new for every attempt.
	useEffect(() => {
		if (isDeleting || !result?.error || !passwordRef.current) return;
		passwordRef.current.value = "";
		passwordRef.current.focus();
	}, [isDeleting, result]);

	return (
		<>
			<PaperHeading onBack={isDeleting ? undefined : () => onShow("me")}>
				Delete your account?
			</PaperHeading>
			<p className="text-pretty px-2">
				Your receipts, photos and prices are deleted for good. This can&apos;t
				be undone.
			</p>
			<button
				type="button"
				className={`mt-1 cursor-pointer ${PAPER_ROW}`}
				disabled={isDeleting}
				onClick={() => onShow("export")}
			>
				<PaperRowContent icon={ExportLine} more>
					Export receipts first
				</PaperRowContent>
			</button>
			<fetcher.Form
				method="post"
				action="/account/delete"
				className="flex flex-col gap-2 px-2"
			>
				<label htmlFor={passwordId} className="mt-2 font-medium text-ink">
					Your password
				</label>
				<input
					ref={passwordRef}
					id={passwordId}
					name="password"
					type="password"
					required
					autoComplete="current-password"
					className="focus-ring h-13 w-full rounded-key border border-rule bg-transparent px-3 text-base text-ink"
				/>
				<PaperError>{!isDeleting && result?.error}</PaperError>
				<button
					type="submit"
					className={`btn mt-2 ${PAPER_BUTTON_DANGER}`}
					disabled={isDeleting}
				>
					{isDeleting ? "Deleting…" : "Delete my account"}
				</button>
				<button
					type="button"
					className={`btn ${PAPER_BUTTON_PLAIN}`}
					disabled={isDeleting}
					onClick={() => onShow("account")}
				>
					Keep my account
				</button>
			</fetcher.Form>
		</>
	);
}
