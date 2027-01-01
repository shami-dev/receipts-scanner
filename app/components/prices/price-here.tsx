import { useState } from "react";
import {
	type Answer,
	canCheck,
	checkPrice,
	type PackSize,
} from "~/lib/prices/answer";
import { readFound, usualSize, verdictText } from "~/lib/prices/answer-words";

/**
 * In the store: is the price on this shelf a good one? The size starts as the
 * one held, or the one bought most, so that most of the time there is only the
 * price to type.
 */
export function PriceHere({
	answer,
	held,
	today,
}: {
	answer: Answer;
	held: PackSize | undefined;
	today: number;
}) {
	const [price, setPrice] = useState("");
	/** As typed, for the pack it was typed over. */
	const [own, setOwn] = useState<{ size: string; over?: string }>();
	if (!canCheck(answer)) return null;

	const size =
		own && own.over === held?.key ? own.size : usualSize(answer, held);
	const found = readFound(answer, price, size, held);
	const verdict = checkPrice(answer, found);
	const words = verdict && verdictText(answer, verdict, found, today);
	return (
		<form
			className="price-here"
			onSubmit={(event) => {
				event.preventDefault();
				// Puts a phone's keyboard away, off the verdict.
				const field = document.activeElement;
				if (field instanceof HTMLElement) field.blur();
			}}
		>
			<label className="min-w-0 max-w-54 flex-[1_1_140px]">
				Price here
				<input
					type="text"
					inputMode="decimal"
					enterKeyHint="done"
					autoComplete="off"
					placeholder="0.00"
					value={price}
					onChange={(event) => setPrice(event.currentTarget.value)}
					className="w-16 max-w-33 flex-1"
				/>
			</label>
			{answer.isRated ? (
				<label>
					for
					<input
						type="text"
						autoComplete="off"
						enterKeyHint="done"
						aria-label="Size"
						value={size}
						onChange={(event) =>
							setOwn({ size: event.currentTarget.value, over: held?.key })
						}
						className="w-21"
					/>
				</label>
			) : (
				<span>each</span>
			)}
			<div aria-live="polite" className="w-full empty:hidden">
				{words && (
					<div className="price-verdict" data-tone={words.tone}>
						<i>{words.sign}</i>
						<p className="wrap-anywhere min-w-0 flex-1 text-pretty font-normal text-base-content text-sm leading-5">
							<b className="block font-semibold text-base text-ink">
								{words.title}
							</b>
							{words.text}
							{words.more && <span className="block">{words.more}</span>}
						</p>
					</div>
				)}
			</div>
		</form>
	);
}
