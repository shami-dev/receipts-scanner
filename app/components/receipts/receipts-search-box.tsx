import { useEffect, useRef, useState } from "react";
import {
	Form,
	Link,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { MagnifyingGlassIcon, XIcon } from "~/components/icons";
import { withParams } from "~/lib/receipts-link";
import { type CategoryPick, readReceiptsSearch } from "~/lib/receipts-search";

/** Marks a navigation as the search box's own. */
const OWN_SEARCH = { searchBox: true };

const hasWords = (text: string) =>
	readReceiptsSearch(new URLSearchParams({ q: text })) !== null;

/**
 * The search box. The URL owns its value and the input is uncontrolled, so it
 * is remounted through `key` whenever something other than its own typing
 * decides what is searched: Back/forward, a category or period picked, a
 * receipt opened. That also drops a search still waiting to be sent, which
 * would otherwise cancel the tap that came after it. Its own searches must not
 * remount it, or typing would lose focus.
 */
export function ReceiptsSearchBox({ query }: { query: string }) {
	const destination = useNavigation().location;
	// Adjusted during render rather than in an effect. `sent` holds this box's
	// own searches that haven't loaded yet: more than one, as the page can still
	// be drawing an earlier one when the next goes out.
	const [sent, setSent] = useState<string[]>([]);
	const [seenQuery, setSeenQuery] = useState(query);
	const [seenDestination, setSeenDestination] = useState(destination);
	const [boxKey, setBoxKey] = useState(0);

	let takenOver = false;
	if (query !== seenQuery) {
		setSeenQuery(query);
		takenOver = !sent.includes(query);
	}
	if (destination !== seenDestination) {
		setSeenDestination(destination);
		if (destination) {
			const next = new URLSearchParams(destination.search).get("q") ?? "";
			// The mark tells it from a link that carries the same text, and `sent`
			// from going Back to a search it once made.
			const own = destination.state?.searchBox && sent.includes(next);
			if (!own) takenOver = true;
		} else if (query === sent.at(-1)) {
			setSent([]);
		}
	}
	if (takenOver) {
		setSent([]);
		setBoxKey((key) => key + 1);
	}

	return (
		<SearchForm
			key={boxKey}
			query={query}
			latest={sent.at(-1) ?? query}
			onSearch={(typed) => setSent((earlier) => [...earlier, typed])}
		/>
	);
}

/**
 * A GET form carrying the rest of the query as hidden fields, submitted 300ms
 * after typing stops, or on Enter.
 *
 * The first search moves the period to "All time", as what is looked for may
 * have been bought long before the last three months. The period button shows
 * it, and a period picked after that stays: clearing the box leaves an empty
 * `?q=` behind, which says the search has begun.
 */
function SearchForm({
	query,
	latest,
	onSearch,
}: {
	query: string;
	/** The last text searched for, loaded or not. */
	latest: string;
	onSearch: (typed: string) => void;
}) {
	const [searchParams] = useSearchParams();
	const submit = useSubmit();
	const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
	const formRef = useRef<HTMLFormElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	useEffect(() => () => clearTimeout(debounce.current), []);

	function search() {
		clearTimeout(debounce.current);
		const form = formRef.current;
		if (!form) return;
		const value = new FormData(form).get("q");
		const typed = typeof value === "string" ? value : "";
		// Typed and taken back, or nothing to look for: not a search, so it
		// mustn't move the period either.
		if (typed === latest || (!hasWords(typed) && !hasWords(latest))) return;
		onSearch(typed);
		submit(form, { replace: true, state: OWN_SEARCH });
	}

	function clear() {
		const input = inputRef.current;
		if (!input) return;
		input.value = "";
		input.focus();
		search();
	}

	// The timer runs whatever `search` is current when it fires: `latest` can
	// have moved on since the keystroke.
	const searchRef = useRef(search);
	useEffect(() => {
		searchRef.current = search;
	});

	const begun =
		searchParams.has("q") || readReceiptsSearch(searchParams) !== null;
	const carried = withParams(
		searchParams,
		begun ? { q: null } : { q: null, range: "all-time" },
	);

	return (
		<Form
			ref={formRef}
			method="get"
			action="/receipts"
			replace
			role="search"
			className="flex flex-1"
			onSubmit={(event) => {
				event.preventDefault();
				search();
			}}
		>
			{[...carried].map(([name, value]) => (
				<input
					key={`${name}=${value}`}
					type="hidden"
					name={name}
					value={value}
				/>
			))}
			<div className="group relative flex flex-1">
				<label className="input input-bordered input-sm flex flex-1 items-center gap-2 max-sm:h-11">
					<MagnifyingGlassIcon
						className="h-4 w-4 text-base-content/50"
						aria-hidden="true"
					/>
					{/* The browser's own clear button is hidden: Safari on iPhone
					    draws none, so the box brings its own. */}
					<input
						ref={inputRef}
						type="search"
						name="q"
						className="grow not-placeholder-shown:mr-5 [&::-webkit-search-cancel-button]:hidden"
						placeholder="Store or product"
						aria-label="Search stores or products"
						defaultValue={query}
						onChange={() => {
							clearTimeout(debounce.current);
							debounce.current = setTimeout(() => searchRef.current(), 300);
						}}
					/>
				</label>
				{/* Shown by CSS while there is text, as the input is uncontrolled.
				    Beside the label, not in it: a label may hold no other control. */}
				<button
					type="button"
					aria-label="Clear search"
					className="focus-ring-inset absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center rounded-field text-base-content/50 hover:text-base-content group-has-[input:placeholder-shown]:hidden"
					onClick={clear}
				>
					<XIcon aria-hidden className="h-3 w-3" />
				</button>
			</div>
		</Form>
	);
}

/**
 * The categories the typed text names, each a link that shows everything
 * bought in it instead. See `categoryPicks` for why they are offered and not
 * searched.
 */
export function CategoryPicks({ picks }: { picks: CategoryPick[] }) {
	const [searchParams] = useSearchParams();
	if (picks.length === 0) return null;
	return (
		<nav aria-label="Matching categories" className="mb-4">
			<ul className="flex flex-wrap gap-2">
				{picks.map(({ kind, id, name }) => (
					<li key={`${kind}:${id}`} className="flex">
						<Link
							to={`/receipts?${withParams(searchParams, { q: null, [kind]: id })}`}
							className="field-trigger focus-ring max-sm:min-h-11 gap-2 text-sm hover:bg-wash"
						>
							{name}
							<span className="text-base-content/70">{kind}</span>
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
