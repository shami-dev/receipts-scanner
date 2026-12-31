import { useEffect, useState } from "react";
import { useRevalidator } from "react-router";
import envelopePicture from "~/assets/pictures/envelope.svg";
import { CheckLine, CopyLine } from "~/components/line-icons";
import {
	PAPER_BUTTON_DANGER,
	PAPER_BUTTON_PLAIN,
	PAPER_BUTTON_PRIMARY,
	PAPER_ROW,
	PaperError,
	PaperHeading,
	PaperRowContent,
	PaperRule,
} from "~/components/shell/paper";
import type { MenuView } from "~/lib/app-menu";
import { clearLoaderCache } from "~/lib/loader-cache";
import {
	readReceiptsAddress,
	replaceReceiptsAddress,
} from "~/lib/receipts-address";

/** The address as the menu knows it: null until read, or when that failed. */
export type AddressState = { address: string | null; failed: boolean };

/** How long "Copied" stays before the button says Copy address again. */
const COPIED_MS = 2000;

export function ForwardByEmail({
	state,
	onState,
	onShow,
}: {
	state: AddressState;
	onState: (state: AddressState) => void;
	onShow: (view: MenuView) => void;
}) {
	const { address, failed } = state;
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (address !== null || failed) return;
		let gone = false;
		void readReceiptsAddress().then((read) => {
			if (!gone) onState({ address: read, failed: read === null });
		});
		return () => {
			gone = true;
		};
	}, [address, failed, onState]);

	useEffect(() => {
		if (!copied) return;
		const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
		return () => window.clearTimeout(timer);
	}, [copied]);

	async function copy() {
		if (address === null) return;
		try {
			await navigator.clipboard.writeText(address);
			setCopied(true);
		} catch {
			// The browser refused the clipboard. The address is on screen and can
			// be selected, so there is nothing to add.
		}
	}

	const at = address?.lastIndexOf("@") ?? -1;
	return (
		<>
			<PaperHeading onBack={() => onShow("add")}>Forward by email</PaperHeading>
			<div className="px-2">
				<img src={envelopePicture} alt="" className="mx-auto mb-3 h-20" />
				{failed ? (
					<div className="flex flex-col gap-3">
						<PaperError>Couldn&apos;t load your receipts address</PaperError>
						<button
							type="button"
							className={`btn ${PAPER_BUTTON_PRIMARY}`}
							onClick={() => onState({ address: null, failed: false })}
						>
							Try again
						</button>
					</div>
				) : (
					<>
						{/* Two lines while it loads too, so nothing moves when it lands. */}
						<p
							aria-busy={address === null}
							className="min-h-17 rounded-key bg-ink/7 px-3 py-2 font-medium font-mono text-ink leading-6 [overflow-wrap:anywhere]"
						>
							{address !== null && (
								<>
									{address.slice(0, at)}
									<wbr />
									{address.slice(at)}
								</>
							)}
						</p>
						<button
							type="button"
							className={`btn mt-2 ${PAPER_BUTTON_PRIMARY}`}
							disabled={address === null}
							onClick={copy}
						>
							{copied ? (
								<CheckLine className="size-5" />
							) : (
								<CopyLine className="size-5" />
							)}
							<span aria-live="polite">
								{copied ? "Copied" : "Copy address"}
							</span>
						</button>
					</>
				)}
				<p className="mt-3 text-pretty">
					Attach a photo or a PDF. Text in the email itself isn&apos;t read.
					What you send waits in To review.
				</p>
			</div>
			<PaperRule />
			<button
				type="button"
				className={`cursor-pointer ${PAPER_ROW}`}
				onClick={() => onShow("auto")}
			>
				<PaperRowContent more>Forward automatically</PaperRowContent>
			</button>
			<button
				type="button"
				className={`cursor-pointer ${PAPER_ROW}`}
				onClick={() => onShow("strange")}
			>
				<PaperRowContent more>
					Getting mail you didn&apos;t send?
				</PaperRowContent>
			</button>
		</>
	);
}

const AUTO_STEPS = [
	"In your mail settings, add your receipts address for forwarding.",
	"The confirmation email shows up in To review. Open it to find the code.",
	"Enter the code in your mail settings.",
];

export function ForwardAutomatically({
	onShow,
}: {
	onShow: (view: MenuView) => void;
}) {
	return (
		<>
			<PaperHeading onBack={() => onShow("mail")}>
				Forward automatically
			</PaperHeading>
			<ol className="grid gap-3 px-2 pt-1 pb-2">
				{AUTO_STEPS.map((step, index) => (
					<li key={step} className="flex gap-3 text-ink">
						<span
							aria-hidden
							className="grid size-7 shrink-0 place-items-center rounded-full bg-ink/9 font-mono font-semibold text-sm"
						>
							{index + 1}
						</span>
						<span className="text-pretty">{step}</span>
					</li>
				))}
			</ol>
		</>
	);
}

export function ReplaceAddress({
	onBusy,
	onReplaced,
	onUnsure,
	onShow,
}: {
	/** Holds the menu open meanwhile, so the answer has somewhere to show. */
	onBusy: (busy: boolean) => void;
	onReplaced: (address: string) => void;
	/** It may have worked with the answer lost, so the old one can't be shown. */
	onUnsure: () => void;
	onShow: (view: MenuView) => void;
}) {
	const [state, setState] = useState<"asking" | "replacing" | "failed">(
		"asking",
	);
	const { revalidate } = useRevalidator();

	async function replace() {
		setState("replacing");
		onBusy(true);
		const address = await replaceReceiptsAddress();
		onBusy(false);
		if (address === null) {
			onUnsure();
			setState("failed");
			return;
		}
		// To review shows the address too, from its loader.
		clearLoaderCache();
		void revalidate();
		onReplaced(address);
	}

	const replacing = state === "replacing";
	return (
		<>
			<PaperHeading onBack={replacing ? undefined : () => onShow("mail")}>
				Mail you didn&apos;t send?
			</PaperHeading>
			<div className="flex flex-col gap-2 px-2">
				<p className="mb-2 text-pretty">
					Someone else may have your receipts address. Replace it with a new
					one, then use the new address when you forward receipts.
				</p>
				<PaperError>
					{state === "failed" && "Couldn't replace your address. Try again."}
				</PaperError>
				<button
					type="button"
					className={`btn ${PAPER_BUTTON_DANGER}`}
					disabled={replacing}
					onClick={replace}
				>
					{replacing ? "Replacing…" : "Replace address"}
				</button>
				<button
					type="button"
					className={`btn ${PAPER_BUTTON_PLAIN}`}
					disabled={replacing}
					onClick={() => onShow("mail")}
				>
					Keep this one
				</button>
			</div>
		</>
	);
}
