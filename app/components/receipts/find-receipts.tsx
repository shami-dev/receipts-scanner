import { useEffect, useId, useRef, useState } from "react";
import {
	Link,
	useLocation,
	useNavigate,
	useNavigation,
	useNavigationType,
	useSearchParams,
} from "react-router";
import { FoodPicture } from "~/components/food-picture";
import { CrossLine, GlassLine } from "~/components/line-icons";
import { searchHref } from "~/lib/receipts-link";
import type { Ideas } from "~/lib/receipts-list";
import type { CategoryPick } from "~/lib/receipts-search";

/** How long after the last key it searches. */
const PAUSE_MS = 300;

/** Kept with the address of a search typed in a box, by that box. */
const typedIn = (state: unknown): string | undefined =>
	(state as { typedIn?: string } | null)?.typedIn;

/**
 * Searching by typing. The address says what is searched for and lags behind
 * the keys, so the box has a text of its own until something other than typing
 * decides what is searched: going back, or a store or category picked.
 */
export function useFind(searched: string) {
	const id = useId();
	const [params] = useSearchParams();
	const { key, state } = useLocation();
	const destination = useNavigation().location;
	const isGoingBack = useNavigationType() === "POP";
	const navigate = useNavigate();
	const [typed, setTyped] = useState<string | null>(null);
	/** Whether what to look for is offered in place of the list. */
	const [isOffering, setIsOffering] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

	const [seenKey, setSeenKey] = useState(key);
	if (key !== seenKey) {
		setSeenKey(key);
		if (isGoingBack || typedIn(state) !== id) {
			setTyped(null);
			setIsOffering(false);
		}
	}

	// A search still waiting would cancel the tap that came after it.
	const isLeaving =
		destination !== undefined && typedIn(destination.state) !== id;
	useEffect(() => {
		if (isLeaving) clearTimeout(timer.current);
	}, [isLeaving]);
	useEffect(() => () => clearTimeout(timer.current), []);

	const text = typed ?? searched;
	function search(next: string) {
		clearTimeout(timer.current);
		const q = next.trim();
		if (q === searched) return;
		navigate(searchHref(params, q ? { q } : {}), {
			// The first one can be gone back from, to the list it began on.
			replace: searched !== "",
			state: { typedIn: id },
			preventScrollReset: true,
		});
	}
	// The timer runs the one there is by then: the address can have moved on.
	const searchRef = useRef(search);
	useEffect(() => {
		searchRef.current = search;
	});

	return {
		inputRef,
		text,
		isOffering: isOffering && searched === "",
		offer: () => setIsOffering(true),
		type: (next: string) => {
			setTyped(next);
			setIsOffering(true);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => searchRef.current(next), PAUSE_MS);
		},
		searchNow: () => search(text),
		/** Empties the box, and an empty one goes back to the list. */
		clear: () => {
			if (text === "") return setIsOffering(false);
			setTyped("");
			setIsOffering(true);
			search("");
			inputRef.current?.focus();
		},
		leave: () => {
			setTyped("");
			setIsOffering(false);
			search("");
			inputRef.current?.blur();
		},
	};
}

type Find = ReturnType<typeof useFind>;

export function SearchBox({ find }: { find: Find }) {
	const { inputRef, text, isOffering } = find;
	return (
		<search>
			<form
				className="relative"
				onSubmit={(event) => {
					event.preventDefault();
					find.searchNow();
					// Puts a phone's keyboard away, off what was found.
					inputRef.current?.blur();
				}}
			>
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
					className="h-12 w-full rounded-key border border-rule/55 bg-card pr-12 pl-10 text-base text-ink placeholder:text-base-content focus-visible:outline-3 focus-visible:outline-ink focus-visible:-outline-offset-2 [&::-webkit-search-cancel-button]:hidden"
					placeholder="Store or product"
					aria-label="Search stores or products"
					value={text}
					onFocus={find.offer}
					onChange={(event) => find.type(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (event.key !== "Escape") return;
						event.preventDefault();
						find.leave();
					}}
				/>
				{(text !== "" || isOffering) && (
					<button
						type="button"
						aria-label={text === "" ? "Back to the list" : "Clear search"}
						onClick={find.clear}
						className="press-ink absolute inset-y-0 right-px my-auto grid size-11 cursor-pointer place-items-center rounded-key text-ink"
					>
						<CrossLine className="size-5" />
					</button>
				)}
			</form>
		</search>
	);
}

const CHIP =
	"focus-ring flex min-h-11 items-center gap-2 rounded-key bg-card px-3 font-medium text-ink hover:shadow-[inset_0_0_0_1px_var(--role-rule)]";

/** Before anything is typed: what one would most likely look for. */
export function SearchIdeas({ ideas: { stores, products } }: { ideas: Ideas }) {
	const [params] = useSearchParams();
	return (
		<div className="pb-6">
			<section>
				<h2 className="mx-1 mt-4 mb-2 font-medium">Stores</h2>
				<ul className="flex flex-wrap gap-2">
					{stores.map(({ name, count }) => (
						<li key={name}>
							<Link to={searchHref(params, { chain: name })} className={CHIP}>
								{name}
								<Times count={count} />
							</Link>
						</li>
					))}
				</ul>
			</section>
			<section>
				<h2 className="mx-1 mt-4 mb-2 font-medium">Bought most</h2>
				<ul className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-2">
					{products.map(({ id, name, picture, count }) => (
						<li key={id} className="grid">
							<Link
								to={searchHref(params, { productType: id })}
								className={`${CHIP} min-h-13 py-2 leading-5`}
							>
								<FoodPicture name={picture} className="size-7 shrink-0" />
								<span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
								<Times count={count} />
							</Link>
						</li>
					))}
				</ul>
			</section>
		</div>
	);
}

const Times = ({ count }: { count: number }) => (
	<span className="font-mono font-normal text-base-content">
		<span className="sr-only">, on </span>
		{count}
		<span className="sr-only"> receipts</span>
	</span>
);

/** The categories the typed words name: each shows all that was bought in it. */
export function CategoryPicks({ picks }: { picks: CategoryPick[] }) {
	const [params] = useSearchParams();
	if (picks.length === 0) return null;
	return (
		<nav aria-label="Matching categories" className="pt-3">
			<ul className="flex flex-wrap gap-2">
				{picks.map(({ kind, id, name }) => (
					<li key={`${kind}:${id}`}>
						<Link to={searchHref(params, { [kind]: id })} className={CHIP}>
							{name}
							<span className="font-normal text-base-content text-sm">
								{kind}
							</span>
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
