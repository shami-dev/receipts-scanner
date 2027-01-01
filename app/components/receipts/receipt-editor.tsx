import { useMemo, useState } from "react";
import {
	Link,
	useLocation,
	useNavigate,
	useNavigation,
	useSubmit,
} from "react-router";
import { BackLine, DownArrowLine } from "~/components/line-icons";
import { OpenReceipt } from "~/components/review/open-receipt";
import {
	BAR_BUTTON,
	BAR_CHECK,
	BAR_SAVE,
} from "~/components/review/open-receipt-bar";
import { UnsavedChangesDialog } from "~/components/review/unsaved-changes-dialog";
import { Toast } from "~/components/ui/toast";
import { useBarHeight } from "~/hooks/use-bar-height";
import { useKeptDraft } from "~/hooks/use-kept-draft";
import { useReceiptDraft } from "~/hooks/use-receipt-draft";
import { useUnsavedChangesGuard } from "~/hooks/use-unsaved-changes-guard";
import { describeCount } from "~/lib/format";
import { savedDraftId } from "~/lib/kept-draft";
import type { ExtractedReceipt } from "~/lib/openai.server";
import type { AddedNames } from "~/lib/product-filing";
import { createReceiptDraft, toExtractedReceipt } from "~/lib/receipt-draft";
import type { ReviewFacts } from "~/lib/review-questions";
import { changesElsewhere, type SameItems } from "~/lib/same-item";
import { describeDraftChanges } from "~/lib/saved-receipt-draft";
import { toastWords } from "~/lib/toast-words";

/** Whether it is worth saving at all was answered when it was. */
const FACTS: ReviewFacts = {
	duplicate: null,
	dateSwap: null,
	isPurchase: undefined,
};
/** Nor is one without any food on it asked about again. */
const SETTLED = ["food"];

/**
 * A saved receipt to put right, on the page of an open review. What differs is
 * how it ends: the bar says what will change, and there is nothing to keep for
 * later.
 */
export function ReceiptEditor({
	receiptId,
	extracted,
	storeName,
	previewUrl,
	addedProducts,
	sameItems,
	viewHref,
	serverError,
}: {
	receiptId: string;
	extracted: ExtractedReceipt;
	storeName: string;
	previewUrl: string | null;
	/** The products this account has added to the list. */
	addedProducts: AddedNames;
	/** The items the user's other receipts have too. */
	sameItems: SameItems;
	/** Where Cancel goes: the receipt as it is saved. */
	viewHref: string;
	/** Why the last Save changed nothing. */
	serverError: { message: string } | null;
}) {
	const { draft, filled, actions } = useReceiptDraft(extracted);
	// The seed `useReceiptDraft` starts from too, so the items' ids line up.
	const saved = useMemo(() => createReceiptDraft(extracted), [extracted]);
	const elsewhere = useMemo(
		() => changesElsewhere(saved, filled, sameItems, addedProducts),
		[saved, filled, sameItems, addedProducts],
	);
	const changes = useMemo(
		() => describeDraftChanges(saved, filled, elsewhere.notes),
		[saved, filled, elsewhere],
	);
	const isDirty = changes.length > 0;

	const navigation = useNavigation();
	const submit = useSubmit();
	const isSaving =
		navigation.state !== "idle" && navigation.formMethod === "POST";
	const [dismissed, setDismissed] = useState<unknown>(null);
	const guard = useUnsavedChangesGuard(isDirty);
	const basis = useMemo(() => JSON.stringify(extracted), [extracted]);
	const dropKeptEdits = useKeptDraft({
		id: savedDraftId(receiptId),
		basis,
		draft: filled,
		isDirty,
		onRestore: actions.replaceDraft,
	});

	const save = () => {
		if (!isDirty || isSaving) return;
		const form = new FormData();
		form.set("intent", "update");
		form.set("payload", JSON.stringify(toExtractedReceipt(filled)));
		form.set("changeElsewhere", JSON.stringify(elsewhere.positions));
		submit(form, { method: "post" });
	};

	return (
		<>
			{serverError && !isSaving && serverError !== dismissed && (
				<Toast
					tone="error"
					picture="torn"
					{...toastWords(serverError.message)}
					action={{ label: "Try again", onClick: save }}
					onDismiss={() => setDismissed(serverError)}
				/>
			)}
			<OpenReceipt
				title={`Edit the receipt from ${storeName}`}
				back={<BackToReceipt to={viewHref} />}
				draft={draft}
				actions={actions}
				scanned={saved}
				facts={FACTS}
				settled={SETTLED}
				addedProducts={addedProducts}
				elsewhere={elsewhere.offers}
				previewUrl={previewUrl}
				isBusy={isSaving}
				onSave={save}
				bar={({ toCheck, onNext, onSave }) => (
					<EditorBar
						changes={changes}
						toCheck={toCheck}
						isSaving={isSaving}
						viewHref={viewHref}
						onNext={onNext}
						onSave={onSave}
					/>
				)}
			/>
			<UnsavedChangesDialog
				{...guard}
				onLeave={() => {
					dropKeptEdits();
					guard.onLeave();
				}}
			/>
		</>
	);
}

/** Back to the receipt, one step in the history when it was opened from it. */
function useBackToReceipt() {
	const { state } = useLocation();
	const navigate = useNavigate();
	const isOneStep =
		(state as { isFromReceipt?: boolean } | null)?.isFromReceipt === true;
	return (event: React.MouseEvent) => {
		const isPlain = !(event.metaKey || event.ctrlKey || event.shiftKey);
		if (!isPlain || !isOneStep) return;
		event.preventDefault();
		navigate(-1);
	};
}

function BackToReceipt({ to }: { to: string }) {
	return (
		<Link
			to={to}
			replace
			onClick={useBackToReceipt()}
			className="press-ink flex h-12 items-center gap-1 rounded-key pr-3 pl-2 font-semibold text-base text-ink"
		>
			<BackLine className="size-5" />
			Receipt
		</Link>
	);
}

function EditorBar({
	changes,
	toCheck,
	isSaving,
	viewHref,
	onNext,
	onSave,
}: {
	/** What will change, each in a few words. */
	changes: string[];
	toCheck: number;
	isSaving: boolean;
	viewHref: string;
	onNext: () => void;
	onSave: () => void;
}) {
	const ref = useBarHeight();
	const onCancel = useBackToReceipt();
	const count = changes.length;
	return (
		<div ref={ref} data-save-bar className="save-bar">
			<p className="mr-auto hidden min-w-0 items-center text-sm @min-[640px]/desk:flex">
				<span className="line-clamp-2">{changes.join(" · ")}</span>
			</p>
			<Link
				to={viewHref}
				replace
				onClick={onCancel}
				className={`${BAR_BUTTON} bg-page text-ink`}
			>
				Cancel
			</Link>
			{toCheck > 0 && (
				<button
					type="button"
					className={`${BAR_CHECK} cursor-pointer`}
					onClick={onNext}
				>
					{`${toCheck} to check`}
					<DownArrowLine className="size-5" />
				</button>
			)}
			<button
				type="button"
				disabled={isSaving || count === 0}
				className={`${BAR_SAVE} grow @min-[640px]/desk:min-w-44 @min-[640px]/desk:grow-0 cursor-pointer`}
				onClick={onSave}
			>
				{isSaving
					? "Saving…"
					: count === 0
						? "No changes yet"
						: `Save ${describeCount(count, "change")}`}
			</button>
		</div>
	);
}
