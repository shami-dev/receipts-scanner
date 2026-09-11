import type { ReactNode } from "react";

interface ReviewSaveBarProps {
	headline: ReactNode;
	detail: ReactNode;
	/** Button label — "Save · next receipt" in a batch, "Save receipt" alone. */
	saveLabel: string;
	isSaving: boolean;
	onDiscard: () => void;
}

/**
 * The bar under the item list: headline + detail on the left, Discard and Save
 * on the right. Mirrors `BatchFooter`'s layout (`app/components/upload/`). Both
 * buttons disable together while saving, so there is never a moment where one
 * looks live and the other is busy. Save is a plain `type="submit"` — the
 * enclosing `<form>` owns the submit handler; there is no `onSave` prop.
 */
export function ReviewSaveBar({
	headline,
	detail,
	saveLabel,
	isSaving,
	onDiscard,
}: ReviewSaveBarProps) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-6 rounded-box border border-hairline bg-base-200/60 px-5 py-4">
			<div className="text-sm">
				<p className="font-medium">{headline}</p>
				<p className="mt-0.5 text-xs text-base-content/70">{detail}</p>
			</div>
			<div className="flex items-center gap-2">
				<button
					type="button"
					className="btn btn-ghost btn-sm"
					onClick={onDiscard}
					disabled={isSaving}
				>
					Discard
				</button>
				<button
					id="save-receipt"
					type="submit"
					className="btn btn-primary btn-sm"
					disabled={isSaving}
				>
					{isSaving && <span className="loading loading-spinner loading-xs" />}
					{isSaving ? "Saving…" : saveLabel}
				</button>
			</div>
		</div>
	);
}
