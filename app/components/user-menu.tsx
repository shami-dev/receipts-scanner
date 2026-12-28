import { useId, useRef, useState } from "react";
import { Form, Link, useNavigation } from "react-router";
import { DeleteAccountDialog } from "~/components/delete-account-dialog";
import { ExitDemoForm } from "~/components/demo/exit-demo-form";
import {
	CaretDownIcon,
	InfoIcon,
	SignOutIcon,
	TrashIcon,
	UserCircleIcon,
} from "~/components/icons";
import { ThemeOptions } from "~/components/theme-menu";
import { scansLeftLabel } from "~/components/upload/quota";

interface UserMenuProps {
	name: string | null | undefined;
	email: string | null | undefined;
	quota: { remaining: number; limit: number };
	/**
	 * The read-only demo: the sample account's address and scan allowance mean
	 * nothing to a visitor, and they have no session to sign out of.
	 */
	demo?: boolean;
}

const MENU_ITEM =
	"focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-sm text-left hover:bg-wash disabled:cursor-not-allowed disabled:opacity-60";

/**
 * The identity control in the app nav: a daisyUI Popover-API dropdown holding
 * the signed-in user's contact info, the scans-left figure, theme options and
 * the Sign out and Delete account buttons. The trigger's accessible name is the user's name at
 * every width, and the icon + name are visible next to each other at every
 * width too, the name truncated to the room the nav leaves; the panel only
 * adds the email above the fold, since the name is already shown on the
 * trigger.
 *
 * This is the only place the scans-left figure and theme toggle live — no
 * standalone `QuotaChip`/`ThemeMenu` in the nav bar — so it renders the same
 * at every width instead of trimming content down for a phone.
 */
export function UserMenu({ name, email, quota, demo = false }: UserMenuProps) {
	const panelRef = useRef<HTMLDivElement>(null);
	const panelId = useId();
	const navigation = useNavigation();
	// `opening` counts the times it was opened: the dialog's key.
	const [deleteDialog, setDeleteDialog] = useState({ opening: 0, open: false });
	// Stays true through the redirect's "loading" phase, until the marketing
	// page has loaded and this menu unmounts.
	const signingOut =
		navigation.state !== "idle" && navigation.formAction === "/logout";
	const label = name ?? email ?? "Account";

	return (
		<>
			<button
				type="button"
				popoverTarget={panelId}
				className="btn btn-ghost btn-sm focus-ring min-w-0 max-w-full font-normal [anchor-name:--user-menu]"
				aria-label={label}
			>
				<UserCircleIcon aria-hidden className="h-4 w-4 shrink-0" />
				<span className="max-w-24 truncate text-sm md:max-w-40">{label}</span>
				<CaretDownIcon
					aria-hidden
					className="hidden h-3 w-3 shrink-0 opacity-60 md:block"
				/>
			</button>

			<div
				ref={panelRef}
				id={panelId}
				popover="auto"
				className="dropdown dropdown-end mt-2 min-w-56 rounded-box border border-hairline bg-base-100 p-2 shadow-lg [position-anchor:--user-menu]"
			>
				{!demo && (
					<>
						{/* The trigger already shows `label` (the name, or the email when
						 * there's no name) — repeat only the other piece of contact info
						 * here, so identity isn't shown twice in the same menu. */}
						{name && email && (
							<p className="truncate px-3 pt-2 text-sm">{email}</p>
						)}
						<p
							className={`px-3 pb-2 text-base-content/70 text-sm ${name && email ? "pt-0" : "pt-2"}`}
						>
							{scansLeftLabel(quota.remaining, quota.limit)}
						</p>
						<hr className="my-1 border-hairline-soft" />
					</>
				)}
				<p className="px-3 pt-2 pb-1 text-base-content/60 text-sm">
					Appearance
				</p>
				<ThemeOptions onSelect={() => panelRef.current?.hidePopover()} />
				<hr className="my-1 border-hairline-soft" />
				<ul>
					<li>
						<Link
							to="/privacy"
							className={MENU_ITEM}
							// The panel is in the top layer: left open, it would sit over the
							// unsaved-changes dialog when that stops the navigation.
							onClick={() => panelRef.current?.hidePopover()}
						>
							<InfoIcon aria-hidden className="h-4 w-4" />
							Privacy
						</Link>
					</li>
					<li>
						{demo ? (
							<ExitDemoForm
								className={MENU_ITEM}
								icon={<SignOutIcon aria-hidden className="h-4 w-4" />}
							/>
						) : (
							<>
								{/* No `hidePopover()` on submit: the panel stays open so the
								 * pending "Signing out…" state is visible until the redirect
								 * lands and the app layout unmounts. */}
								<Form method="post" action="/logout">
									<button
										type="submit"
										disabled={signingOut}
										className={MENU_ITEM}
									>
										<SignOutIcon aria-hidden className="h-4 w-4" />
										{signingOut ? "Signing out…" : "Sign out"}
									</button>
								</Form>
							</>
						)}
					</li>
					{!demo && (
						<li>
							<button
								type="button"
								className={`${MENU_ITEM} cursor-pointer`}
								// Closed first: the panel hands focus back to the trigger, which
								// is where the dialog then returns it on Cancel.
								onClick={() => {
									panelRef.current?.hidePopover();
									setDeleteDialog(({ opening }) => ({
										opening: opening + 1,
										open: true,
									}));
								}}
							>
								<TrashIcon aria-hidden className="h-4 w-4" />
								Delete account
							</button>
						</li>
					)}
				</ul>
			</div>

			{deleteDialog.opening > 0 && (
				<DeleteAccountDialog
					key={deleteDialog.opening}
					open={deleteDialog.open}
					onCancel={() =>
						setDeleteDialog(({ opening }) => ({ opening, open: false }))
					}
				/>
			)}
		</>
	);
}
