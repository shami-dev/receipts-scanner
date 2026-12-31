import { BottomSheet } from "~/components/ui/bottom-sheet";
import type { FailedEmailRow } from "~/lib/to-review-rows";

const BUTTON = "btn h-12 rounded-key font-semibold text-base";

/**
 * An email that no receipt, or not every one, was read from: why, what it says,
 * and what can be done about it.
 */
export function EmailSheet({
	email,
	onRetry,
	onDismiss,
	onClose,
}: {
	email: FailedEmailRow;
	/** Left out when another try would turn nothing up. */
	onRetry?: () => void;
	/** Left out in the demo. */
	onDismiss?: () => void;
	onClose: () => void;
}) {
	const { from, day, subject, reason, preview } = email;
	return (
		<BottomSheet
			view={email.id}
			title={subject ?? "Email without a subject"}
			note={`From ${from}, ${day}`}
			onClose={onClose}
		>
			<ul className="pt-4 text-pretty text-ink">
				{reason.map((line) => (
					<li key={line}>{line}</li>
				))}
			</ul>
			{/* Plain text only: it is someone else's mail, so it is never read as
			 * HTML or turned into links. */}
			{preview && (
				<p className="mt-4 whitespace-pre-wrap text-pretty rounded-key bg-page p-3 [overflow-wrap:anywhere]">
					{preview}
				</p>
			)}
			<div className="mt-5 grid gap-2">
				{onRetry && (
					<button
						type="button"
						className={`${BUTTON} btn-primary`}
						onClick={onRetry}
					>
						Try again
					</button>
				)}
				{onDismiss && (
					<button
						type="button"
						className={`${BUTTON} border-0 bg-page text-ink shadow-none cursor-pointer`}
						onClick={onDismiss}
					>
						Dismiss email
					</button>
				)}
			</div>
		</BottomSheet>
	);
}
