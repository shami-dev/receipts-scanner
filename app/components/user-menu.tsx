import { useId, useRef, useState } from "react";
import { CaretDownIcon, SignOutIcon, UserCircleIcon } from "~/components/icons";
import { ThemeOptions } from "~/components/theme-menu";
import { scansLeftLabel } from "~/components/upload/quota";
import { authClient } from "~/lib/auth-client";

interface UserMenuProps {
	name: string | null | undefined;
	email: string | null | undefined;
	quota: { remaining: number; limit: number };
}

/**
 * The identity control in the app nav: a daisyUI Popover-API dropdown holding
 * the signed-in user's contact info and a Sign out button. The trigger's
 * accessible name is the user's name at every width, and the name is visible
 * next to the icon at every width too; the panel only adds the email above
 * the fold, since the name is already shown on the trigger.
 *
 * Below `md` the panel also holds the scans-left figure and the theme
 * options — the standalone `QuotaChip`/`ThemeMenu` in the nav are hidden at
 * that width for lack of room, so this is the only place they're reachable
 * on a phone. At `md`+ that section is hidden since the same controls are
 * already visible standalone in the bar.
 */
export function UserMenu({ name, email, quota }: UserMenuProps) {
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
				<span className="max-w-24 truncate text-sm md:max-w-40">{label}</span>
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
				{/* The trigger already shows `label` (the name, or the email when
				 * there's no name) — repeat only the other piece of contact info
				 * here, so identity isn't shown twice in the same menu. */}
				{name && email && (
					<>
						<p className="truncate px-3 py-2 text-base-content/70 text-sm">
							{email}
						</p>
						<hr className="my-1 border-hairline-soft" />
					</>
				)}
				<div className="md:hidden">
					<p className="px-3 py-2 font-mono text-xs text-base-content/70">
						{scansLeftLabel(quota.remaining, quota.limit)}
					</p>
					<hr className="my-1 border-hairline-soft" />
					<ThemeOptions onSelect={() => panelRef.current?.hidePopover()} />
					<hr className="my-1 border-hairline-soft" />
				</div>
				<ul>
					<li>
						{/* No `hidePopover()` on click: a successful sign-out navigates
						 * away via `window.location.href`, and a failed one should keep
						 * the panel open so the disabled/pending state stays visible. */}
						<button
							type="button"
							disabled={signingOut}
							className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-left text-sm hover:bg-wash disabled:cursor-not-allowed disabled:opacity-60"
							onClick={() => void handleSignOut()}
						>
							<SignOutIcon aria-hidden className="h-4 w-4" />
							{signingOut ? "Signing out…" : "Sign out"}
						</button>
					</li>
				</ul>
			</div>
		</>
	);
}
