import { CheckIcon } from "~/components/icons";
import type { ProductChoice, QuestionChoice } from "~/lib/product-search";

interface ItemQuestionProps {
	/** The row's place in the list, for the label. */
	index: number;
	choices: QuestionChoice[];
	onPick: (product: ProductChoice) => void;
	/** Goes to the Product field, for a product that isn't among the choices. */
	onSomethingElse: () => void;
	/** Whether the item's fields are open below it. */
	isOpen: boolean;
}

/**
 * "Which one is it?" for an item the scan wasn't sure of, answered with one tap
 * whether the item is folded or open. The answer stays pressed, so it can be
 * seen and changed.
 */
export function ItemQuestion({
	index,
	choices,
	onPick,
	onSomethingElse,
	isOpen,
}: ItemQuestionProps) {
	const labelId = `item-${index}-question`;
	return (
		// In line with the item's name, past the tone ring.
		<fieldset
			aria-labelledby={labelId}
			className={`flex min-w-0 flex-col gap-2 pr-5 pb-4 pl-14 ${isOpen ? "pt-3" : ""}`}
		>
			<div className="flex items-center justify-between gap-3 text-sm">
				<span id={labelId}>Which one is it?</span>
				<button
					type="button"
					className="focus-ring -my-3 shrink-0 cursor-pointer py-3"
					onClick={onSomethingElse}
				>
					<span className="text-link">Something else</span>
				</button>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				{choices.map(({ product, isPicked, isNew }) => (
					<button
						key={product.name}
						type="button"
						aria-pressed={isPicked}
						onClick={() => onPick(product)}
						className={`focus-ring inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-field border px-3 text-left font-medium text-sm transition-colors ${
							isPicked
								? "border-primary/60 bg-primary/10 text-primary-ink"
								: "border-base-content/20 bg-base-100 hover:bg-wash"
						}`}
					>
						{isPicked && <CheckIcon aria-hidden className="h-3 w-3 shrink-0" />}
						{isNew && !isPicked ? `Add “${product.name}”` : product.name}
					</button>
				))}
			</div>
		</fieldset>
	);
}
