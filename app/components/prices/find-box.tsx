import { BackLine, CrossLine, GlassLine } from "~/components/line-icons";
import type { Find } from "~/components/prices/use-find";

const BOX_BUTTON =
	"press-ink grid size-11 shrink-0 place-items-center rounded-key text-ink";

/**
 * Finds a price, on Prices and on Receipts. A tap or a key opens it, and not
 * the focus: going through the page by keyboard would open it on the way.
 */
export function FindBox({
	find,
	label = "",
	onForget,
}: {
	find: Find;
	/** What the list is narrowed to, which the box says while it is closed. */
	label?: string;
	/** Back to the whole list. */
	onForget?: () => void;
}) {
	const { inputRef, isOpen } = find;
	const text = isOpen || find.isAhead ? find.text : label;
	return (
		<search>
			<form
				className="flex items-center gap-1"
				onSubmit={(event) => {
					event.preventDefault();
					if (isOpen) find.submit();
					else find.open(label);
				}}
			>
				{isOpen && (
					<button
						type="button"
						aria-label="Close search"
						onClick={find.leave}
						className={`-ml-2 cursor-pointer desk:hidden ${BOX_BUTTON}`}
					>
						<BackLine className="size-5" />
					</button>
				)}
				{/* The input stays the same one when the search opens: on an iPhone the
				 * keyboard belongs to it. */}
				<div className="relative min-w-0 flex-1">
					<GlassLine className="pointer-events-none absolute inset-y-0 left-3 my-auto size-5" />
					{/* The browser's own clear button is hidden: Safari on iPhone draws
					 * none, so the box brings its own. */}
					<input
						ref={inputRef}
						type="search"
						enterKeyHint="search"
						autoComplete="off"
						autoCorrect="off"
						spellCheck={false}
						className={`h-12 w-full cursor-text rounded-key border border-rule/55 bg-card pl-10 text-base text-ink placeholder:text-base-content focus-visible:outline-3 focus-visible:outline-ink focus-visible:-outline-offset-2 [&::-webkit-search-cancel-button]:hidden ${text === "" ? "pr-2" : "pr-12"}`}
						placeholder="Product, brand or category"
						aria-label="Find a price: product, brand or category"
						value={text}
						onClick={(event) => {
							if (isOpen) return;
							// Typing replaces what the list was narrowed to.
							event.currentTarget.select();
							find.open(label);
						}}
						onChange={(event) => find.type(event.currentTarget.value)}
						onKeyDown={(event) => {
							if (event.key !== "Escape" || !isOpen) return;
							event.preventDefault();
							find.leave();
						}}
					/>
					{(text !== "" || isOpen) && (
						<button
							type="button"
							aria-label={text === "" ? "Close search" : "Clear"}
							onClick={isOpen ? find.clear : onForget}
							className={`absolute inset-y-0 right-px my-auto cursor-pointer ${BOX_BUTTON} ${text === "" ? "max-desk:hidden" : ""}`}
						>
							<CrossLine className="size-5" />
						</button>
					)}
				</div>
			</form>
		</search>
	);
}
