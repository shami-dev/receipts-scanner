import { useState } from "react";
import { CheckIcon, CopyIcon } from "~/components/icons";
import { Panel } from "~/components/ui/panel";

interface AddressCardProps {
	email: string;
	onReplace: () => void;
	className?: string;
}

/** How long "Copied" stays shown before the button reverts. */
const COPIED_FEEDBACK_MS = 2000;

/**
 * "Forward receipts by email" on `/to-review` — forward a receipt here and it
 * lands in the queue the same as a scan would. The address itself is created
 * lazily by the loader, so this only ever renders once one exists.
 *
 * Laid out as a narrow column: it is the page's side rail on desktop, and sits
 * below the queue (or inside the empty state) on mobile.
 */
export function AddressCard({ email, onReplace, className }: AddressCardProps) {
	const [copied, setCopied] = useState(false);
	const at = email.lastIndexOf("@");
	const local = at > 0 ? email.slice(0, at) : email;
	const domain = at > 0 ? email.slice(at + 1) : null;

	async function handleCopy() {
		try {
			await navigator.clipboard.writeText(email);
			setCopied(true);
			window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
		} catch {
			// Clipboard access can be denied (permissions, insecure context); the
			// address is still selectable text, so nothing is actually lost.
		}
	}

	return (
		<Panel
			title="Forward receipts by email"
			className={className}
			footer={
				<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
					<p className="text-pretty text-xs text-base-content/70">
						Getting mail you didn&apos;t send?
					</p>
					<button
						type="button"
						className="btn btn-ghost btn-sm -mx-3"
						onClick={onReplace}
					>
						Replace address
					</button>
				</div>
			}
		>
			<div className="flex flex-col gap-4 px-5 py-4">
				<div className="flex flex-col gap-2">
					{/* A narrow rail wraps it after the "@" first, and mid-part only
					    when a part alone is still too wide. */}
					<p className="rounded-field bg-wash px-3 py-2 font-mono text-sm [overflow-wrap:anywhere]">
						{local}
						{domain && (
							<>
								@<wbr />
								{domain}
							</>
						)}
					</p>
					<button
						type="button"
						className="btn btn-outline btn-sm"
						onClick={handleCopy}
					>
						{copied ? (
							<CheckIcon aria-hidden className="h-4 w-4" />
						) : (
							<CopyIcon aria-hidden className="h-4 w-4" />
						)}
						{copied ? "Copied" : "Copy address"}
					</button>
				</div>
				<ol className="flex list-decimal flex-col gap-1 pl-5 text-pretty text-sm text-base-content/80">
					<li>Forward a receipt email to this address.</li>
					<li>Each attached photo or PDF is scanned, like an upload.</li>
					<li>It shows up here, ready to review.</li>
				</ol>
				<p className="text-pretty text-xs text-base-content/70">
					Only attachments are read — a receipt written in the email itself
					isn&apos;t.
				</p>
				<p className="text-pretty text-xs text-base-content/70">
					Setting up auto-forwarding? Your mail provider&apos;s confirmation
					email shows up here. Choose Show message to find the code.
				</p>
			</div>
		</Panel>
	);
}
