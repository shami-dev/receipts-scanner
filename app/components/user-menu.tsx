import { useId, useRef, useState } from "react";
import { CaretDownIcon, SignOutIcon, UserCircleIcon } from "~/components/icons";
import { authClient } from "~/lib/auth-client";

interface UserMenuProps {
	name: string | null | undefined;
	email: string | null | undefined;
}

/**
 * The identity control in the app nav: a daisyUI Popover-API dropdown holding
 * the signed-in user's name/email and a Sign out button. The trigger's
 * accessible name is the user's name at every width; below `md` only the icon
 * is visible and the name is `sr-only`.
 */
export function UserMenu({ name, email }: UserMenuProps) {
	const panelRef = useRef<HTMLDivElement>(null);
	const panelId = useId();
	const [signingOut, setSigningOut] = useState(false);
	const label = name ?? email ?? "Account";

	async function handleSignOut() {
		setSigningOut(true);
		await authClient.signOut({
			fetchOptions: {
				onSuccess: () => {
					window.location.href = "/";
				},
				// A failed request never reaches `onSuccess`'s navigation, so
				// without this the button would stay disabled forever.
				onError: () => {
					setSigningOut(false);
				},
			},
		});
	}

	return (
		<>
			<button
				type="button"
				popoverTarget={panelId}
				className="btn btn-ghost btn-sm font-normal [anchor-name:--user-menu]"
				aria-label={label}
			>
				<UserCircleIcon aria-hidden className="h-4 w-4 md:hidden" />
				<span className="sr-only max-w-40 truncate text-sm md:not-sr-only">
					{label}
				</span>
				<CaretDownIcon
					aria-hidden
					className="hidden h-3 w-3 opacity-60 md:block"
				/>
			</button>

			<div
				ref={panelRef}
				id={panelId}
				popover="auto"
				className="dropdown dropdown-end mt-2 min-w-56 rounded-box border border-hairline bg-base-100 p-2 shadow-lg [position-anchor:--user-menu]"
			>
				<div className="px-3 py-2">
					<p className="truncate font-medium text-sm">{name ?? "Account"}</p>
					{email && (
						<p className="truncate text-base-content/70 text-xs">{email}</p>
					)}
				</div>
				<hr className="my-1 border-hairline-soft" />
				{/* No `hidePopover()` on click: a successful sign-out navigates away
				 * via `window.location.href`, and a failed one should keep the panel
				 * open so the disabled/pending state stays visible. */}
				<button
					type="button"
					disabled={signingOut}
					className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-left text-sm hover:bg-wash disabled:cursor-not-allowed disabled:opacity-60"
					onClick={() => void handleSignOut()}
				>
					<SignOutIcon aria-hidden className="h-4 w-4" />
					{signingOut ? "Signing out…" : "Sign out"}
				</button>
			</div>
		</>
	);
}
