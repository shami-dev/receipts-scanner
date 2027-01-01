import { Form, Link, useNavigation } from "react-router";
import { ExitDemoForm } from "~/components/demo/exit-demo-form";
import {
	BinLine,
	ExitLine,
	ExportLine,
	InfoLine,
	PersonLine,
} from "~/components/line-icons";
import {
	PAPER_ROW,
	PAPER_ROW_DANGER,
	PaperHeading,
	PaperRowContent,
	PaperRule,
} from "~/components/shell/paper";
import { ThemePicker } from "~/components/theme-picker";
import { type MenuView, scanBars } from "~/lib/app-menu";

export interface Account {
	name: string | null | undefined;
	email: string | null | undefined;
	quota: { remaining: number; limit: number };
	/**
	 * The read-only demo: the sample account's address and scans mean nothing to
	 * a visitor, and they have no session to sign out of.
	 */
	demo: boolean;
}

/** The name on the header's button, at every width. */
export function accountLabel({ name, email }: Account): string {
	return name || email || "Account";
}

export function AccountMenu({
	account,
	onShow,
	onClose,
}: {
	account: Account;
	onShow: (view: MenuView) => void;
	onClose: () => void;
}) {
	const { name, email, demo, quota } = account;
	const navigation = useNavigation();
	// Stays true through the redirect, until the home page has loaded.
	const signingOut =
		navigation.state !== "idle" && navigation.formAction === "/logout";

	return (
		<>
			<PaperHeading>{demo ? "Demo" : accountLabel(account)}</PaperHeading>
			{!demo && (
				<>
					{name && email && (
						<p className="px-2 [overflow-wrap:anywhere]">{email}</p>
					)}
					<PaperRule />
					<ScansLeft {...quota} />
				</>
			)}
			<PaperRule />
			<ThemePicker />
			<PaperRule />
			{!demo && (
				<button
					type="button"
					className={`cursor-pointer ${PAPER_ROW}`}
					onClick={() => onShow("me")}
				>
					<PaperRowContent icon={PersonLine} more>
						Your account
						<small className="block font-normal text-base text-base-content leading-5">
							Export receipts and more
						</small>
					</PaperRowContent>
				</button>
			)}
			<Link to="/privacy" className={PAPER_ROW} onClick={onClose}>
				<PaperRowContent icon={InfoLine}>Privacy</PaperRowContent>
			</Link>
			{demo ? (
				<ExitDemoForm
					className={PAPER_ROW}
					icon={<ExitLine className="size-6 shrink-0" />}
				/>
			) : (
				// The menu stays open while it signs out, to show that it does.
				<Form method="post" action="/logout">
					<button type="submit" disabled={signingOut} className={PAPER_ROW}>
						<PaperRowContent icon={ExitLine}>
							{signingOut ? "Signing out…" : "Sign out"}
						</PaperRowContent>
					</button>
				</Form>
			)}
		</>
	);
}

/** Today's scans as a barcode, one bar each, the used ones pale. */
function ScansLeft({ remaining, limit }: Account["quota"]) {
	return (
		<div className="px-2">
			<div aria-hidden className="flex h-8 gap-[2px]">
				{scanBars(remaining, limit).map(({ width, used }, index) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: the bars are only their place in the row
						key={index}
						className={used ? "bg-quiet" : "bg-ink"}
						style={{ flexGrow: width }}
					/>
				))}
			</div>
			<p className="mt-2">
				<b className="font-mono font-semibold text-ink">{remaining}</b> of{" "}
				{limit} scans left today
			</p>
		</div>
	);
}

export function YourAccount({
	account: { name, email },
	onShow,
}: {
	account: Account;
	onShow: (view: MenuView) => void;
}) {
	return (
		<>
			<PaperHeading onBack={() => onShow("account")}>Your account</PaperHeading>
			<dl className="grid gap-3 px-2 pt-1">
				{name && <Detail label="Name">{name}</Detail>}
				{email && <Detail label="Email">{email}</Detail>}
			</dl>
			<PaperRule />
			<button
				type="button"
				className={`cursor-pointer ${PAPER_ROW}`}
				onClick={() => onShow("export")}
			>
				<PaperRowContent icon={ExportLine} more>
					Export receipts
				</PaperRowContent>
			</button>
			<PaperRule />
			<button
				type="button"
				className={`cursor-pointer ${PAPER_ROW_DANGER}`}
				onClick={() => onShow("leave")}
			>
				<PaperRowContent icon={BinLine} more>
					Delete account
				</PaperRowContent>
			</button>
		</>
	);
}

function Detail({ label, children }: { label: string; children: string }) {
	return (
		<div>
			<dt className="text-sm">{label}</dt>
			<dd className="font-medium text-ink [overflow-wrap:anywhere]">
				{children}
			</dd>
		</div>
	);
}
