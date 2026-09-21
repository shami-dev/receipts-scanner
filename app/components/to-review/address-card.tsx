import { useState } from "react";
import { CheckIcon, CopyIcon } from "~/components/icons";
import { Panel } from "~/components/ui/panel";

interface AddressCardProps {
	email: string;
	onReplace: () => void;
}

/** How long "Copied" stays shown before the button reverts. */
const COPIED_FEEDBACK_MS = 2000;

/**
 * "Your receipts address" on `/to-review` — forward a receipt here and it lands
 * in the queue the same as a scan would. The address itself is created
 * lazily by the loader, so this only ever renders once one exists.
 */
export function AddressCard({ email, onReplace }: AddressCardProps) {
	const [copied, setCopied] = useState(false);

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
		<Panel title="Your receipts address" className="mb-4">
			<div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
				<div className="min-w-0">
					<p className="truncate font-mono text-sm">{email}</p>
					<p className="mt-1 text-xs text-base-content/70">
						Forward a receipt here and it lands in To review.
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-2">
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
						{copied ? "Copied" : "Copy"}
					</button>
					<button
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={onReplace}
					>
						Replace address
					</button>
				</div>
			</div>
		</Panel>
	);
}
