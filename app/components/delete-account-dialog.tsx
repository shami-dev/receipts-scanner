import { useEffect, useId, useRef } from "react";
import { useFetcher } from "react-router";
import { AuthFormError } from "~/components/auth/auth-form";
import { ModalDialog } from "~/components/ui/modal-dialog";
import type { action } from "~/routes/account.delete";

/**
 * Confirms deleting the account, with the password. Give each opening its own
 * `key`, so it starts with no error left over from the last one, and close it
 * with `open`: unmounting it instead would lose the focus the closing dialog
 * hands back. On success the action redirects to the home page.
 */
export function DeleteAccountDialog({
	open,
	onCancel,
}: {
	open: boolean;
	onCancel: () => void;
}) {
	const fetcher = useFetcher<typeof action>();
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const passwordRef = useRef<HTMLInputElement>(null);
	const headingId = useId();
	const descriptionId = useId();
	const formId = useId();
	const passwordId = useId();
	const isDeleting = fetcher.state !== "idle";
	const result = fetcher.data;

	// Uncontrolled, like the auth forms' passwords: after a refusal, empty it and
	// put the cursor back. Keyed on the result object, new for every attempt.
	useEffect(() => {
		if (isDeleting || !result?.error || !passwordRef.current) return;
		passwordRef.current.value = "";
		passwordRef.current.focus();
	}, [isDeleting, result]);

	return (
		<ModalDialog
			open={open}
			headingId={headingId}
			descriptionId={descriptionId}
			onCancel={onCancel}
			busy={isDeleting}
			initialFocusRef={cancelButtonRef}
			footer={
				<>
					<button
						ref={cancelButtonRef}
						type="button"
						className="btn btn-outline btn-sm"
						onClick={onCancel}
						disabled={isDeleting}
					>
						Cancel
					</button>
					<button
						type="submit"
						form={formId}
						className="btn btn-error btn-sm"
						disabled={isDeleting}
					>
						{isDeleting && (
							<span className="loading loading-spinner loading-xs" />
						)}
						Delete account
					</button>
				</>
			}
		>
			<h2 id={headingId} className="text-lg font-semibold tracking-tight">
				Delete your account?
			</h2>
			<p
				id={descriptionId}
				className="text-pretty text-sm text-base-content/80"
			>
				Your receipts, their photos and your spending history are deleted for
				good. This can't be undone.
			</p>
			{/* Only while open, so a typed password doesn't stay in the page. */}
			{open && (
				<fetcher.Form
					id={formId}
					method="post"
					action="/account/delete"
					className="flex flex-col gap-4"
				>
					<div className="flex flex-col gap-2">
						<label
							htmlFor={passwordId}
							className="font-medium text-sm text-base-content"
						>
							Your password
						</label>
						<input
							ref={passwordRef}
							id={passwordId}
							name="password"
							type="password"
							className="input input-bordered w-full"
							required
							autoComplete="current-password"
						/>
					</div>
					<AuthFormError error={result?.error} pending={isDeleting} />
				</fetcher.Form>
			)}
		</ModalDialog>
	);
}
