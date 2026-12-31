import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { useLocation, useNavigation } from "react-router";
import {
	type Account,
	AccountMenu,
	accountLabel,
	YourAccount,
} from "~/components/shell/account-menu";
import {
	AddMenu,
	FilePickers,
	type PickerInputs,
} from "~/components/shell/add-menu";
import { AppHeader } from "~/components/shell/app-header";
import { DeleteAccount } from "~/components/shell/delete-account";
import {
	type AddressState,
	ForwardAutomatically,
	ForwardByEmail,
	ReplaceAddress,
} from "~/components/shell/forward-by-email";
import { PaperMenu } from "~/components/shell/paper";
import { ShellActionsProvider } from "~/components/shell/shell-actions";
import { TabBar } from "~/components/shell/tab-bar";
import { useAppMenu } from "~/components/shell/use-app-menu";
import { type MenuView, menuOf, menuTitle } from "~/lib/app-menu";
import {
	hasOwnBar,
	hasOwnHeader,
	isTaskScreen,
	pageChangeTarget,
} from "~/lib/app-shell";

const NO_ADDRESS: AddressState = { address: null, failed: false };

/**
 * The frame around every signed-in page: the header, the phone's bar at the
 * bottom, and the two menus that come out of them on paper. What the bars cover
 * is in `--head` and `--foot` (`styles/shell.css`), for anything a page pins.
 *
 * Stacking, low to high: a page's own pinned parts (up to 30), the bars 40, a
 * toast 45, the dimmer 50, the bar whose menu is open 60, the loading line 70.
 * A modal dialog is in the browser's top layer, over all of it.
 */
export function AppFrame({
	account,
	waiting,
	emailIntake,
	banner,
	children,
}: {
	account: Account;
	waiting: number;
	emailIntake: boolean;
	/** Above the header, scrolling away with the page. */
	banner?: ReactNode;
	children: ReactNode;
}) {
	const { view, wide, show, close, toggle, hold, headerRef, frameRef } =
		useAppMenu();
	const [address, setAddress] = useState(NO_ADDRESS);
	const pickersRef = useRef<PickerInputs>({});
	const { pathname, search } = useLocation();
	const loadingPath = pageChangeTarget(useNavigation(), pathname);
	const { demo } = account;

	const onReplaced = useCallback(
		(replaced: string) => {
			setAddress({ address: replaced, failed: false });
			show("mail");
		},
		[show],
	);

	const isOpen = view !== null;
	const accountOpen = isOpen && menuOf(view) === "account";
	const addOpen = isOpen && !accountOpen;
	// Add comes out of the bottom bar on a phone, out of the header from 700px.
	const fromTabs = addOpen && !wide;

	const forgetAddress = useCallback(() => setAddress(NO_ADDRESS), []);

	const actions = useMemo(
		() =>
			demo
				? {}
				: {
						addReceipts: () => show("add"),
						forwardByEmail: emailIntake
							? () => {
									forgetAddress();
									show("mail");
								}
							: undefined,
					},
		[demo, emailIntake, forgetAddress, show],
	);

	const views: Record<MenuView, () => ReactNode> = {
		add: () => (
			<AddMenu
				onPick={(kind) => pickersRef.current[kind]?.click()}
				// Read anew each time: To review can replace the address too.
				onForward={actions.forwardByEmail}
			/>
		),
		mail: () => (
			<ForwardByEmail state={address} onState={setAddress} onShow={show} />
		),
		auto: () => <ForwardAutomatically onShow={show} />,
		strange: () => (
			<ReplaceAddress
				onBusy={hold}
				onReplaced={onReplaced}
				onUnsure={forgetAddress}
				onShow={show}
			/>
		),
		account: () => (
			<AccountMenu account={account} onShow={show} onClose={close} />
		),
		me: () => <YourAccount account={account} onShow={show} />,
		leave: () => <DeleteAccount onBusy={hold} onShow={show} />,
	};
	const paper = view && (
		<PaperMenu from={fromTabs ? "tabs" : "header"} label={menuTitle(view)}>
			{views[view]()}
		</PaperMenu>
	);

	return (
		<div
			ref={frameRef}
			data-app-shell={hasOwnBar(pathname, search) ? "own-bar" : "tabs"}
			data-own-head={hasOwnHeader(pathname) || undefined}
			data-menu-open={isOpen || undefined}
			className="min-h-dvh pb-(--room)"
		>
			{!demo && <FilePickers inputs={pickersRef} onPicked={close} />}
			{banner && <div inert={isOpen}>{banner}</div>}
			<AppHeader
				ref={headerRef}
				account={accountLabel(account)}
				waiting={waiting}
				loadingPath={loadingPath}
				demo={demo}
				calmAdd={
					isTaskScreen(pathname, search) || pathname.startsWith("/to-review")
				}
				accountOpen={accountOpen}
				addOpen={addOpen && wide}
				onAccount={() => toggle("account")}
				onAdd={() => toggle("add")}
				inert={fromTabs}
			>
				{!fromTabs && paper}
			</AppHeader>
			{/* Horizontal inset only narrows below `sm`: a phone has less room to
			 * give up than a tablet or desktop does. */}
			<div inert={isOpen} className="px-3 pt-4 pb-4 sm:px-4">
				<ShellActionsProvider value={actions}>{children}</ShellActionsProvider>
			</div>
			{!hasOwnBar(pathname, search) && (
				<TabBar
					waiting={waiting}
					loadingPath={loadingPath}
					demo={demo}
					onUpload={pathname === "/upload"}
					addOpen={fromTabs}
					onAdd={() => toggle("add")}
					inert={isOpen && !fromTabs}
				>
					{fromTabs && paper}
				</TabBar>
			)}
			{/* Not a tab stop: Escape closes too, and so does the button that
			 * opened the menu, which stays above this. */}
			{isOpen && (
				<button
					type="button"
					tabIndex={-1}
					aria-label="Close the menu"
					onClick={close}
					className="fixed inset-0 z-50 cursor-default bg-(--dim) transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none"
				/>
			)}
		</div>
	);
}
