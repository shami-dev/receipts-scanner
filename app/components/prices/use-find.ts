import { useEffect, useId, useRef, useState } from "react";
import {
	useLocation,
	useNavigate,
	useNavigation,
	useNavigationType,
	useSearchParams,
} from "react-router";
import { isDeskNow } from "~/hooks/use-is-desk";
import { type FindRequest, findSearch, readFind } from "~/lib/prices/find-link";
import type { Thing } from "~/lib/prices/types";

/**
 * How long after the last key the address follows. Safari refuses an address
 * that changes with every key.
 */
const PAUSE_MS = 300;
/** A tap this soon after another is the same one: two would go twice as far. */
const SAME_TAP_MS = 400;

/** Kept with the history entry of an open search. */
interface FindState {
	/** The box that made this entry, which goes on with what is typed in it. */
	typedIn?: string;
	/** How many entries back the page without the search is. */
	findDepth?: number;
	/** The search was open when the page was: there is none to go back to. */
	isFindStart?: boolean;
	/** One back is the list this result was picked from. */
	isPick?: boolean;
}

const readState = (state: unknown): FindState => (state as FindState) ?? {};

/**
 * The search box and what it has found. What is typed counts at once; the
 * address follows when the typing pauses, so that going back from a receipt
 * finds the search as it was.
 */
export function useFind() {
	const id = useId();
	const [params] = useSearchParams();
	const { key, state, hash } = useLocation();
	const destination = useNavigation().location;
	const isGoingBack = useNavigationType() === "POP";
	const navigate = useNavigate();
	/** Ahead of the address, or null when that says it. */
	const [typed, setTyped] = useState<string | null>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const movedAt = useRef(0);
	/** Asked for, and not there yet: asked again it would be there twice. */
	const isOpening = useRef(false);

	const [seenKey, setSeenKey] = useState(key);
	if (key !== seenKey) {
		setSeenKey(key);
		if (isGoingBack || readState(state).typedIn !== id) setTyped(null);
	}

	const asked = readFind(params);
	const isOpen = asked !== null;
	const text = typed ?? asked?.text ?? "";
	const { findDepth = 0, isFindStart = isOpen, isPick } = readState(state);
	const isStart = isFindStart && findDepth === 0;

	function go(
		find: FindRequest | null,
		{ replace = false, ...own }: { replace?: boolean } & FindState = {},
	) {
		clearTimeout(timer.current);
		if (!replace) movedAt.current = Date.now();
		const next: FindState = {
			findDepth: isStart || replace ? findDepth : findDepth + 1,
			isFindStart: isStart,
			...own,
		};
		return navigate(
			{ search: findSearch(params, find) },
			// A new list or answer is read from its top; one being typed stays.
			{
				replace,
				state: find && next,
				preventScrollReset: isOpen && "typedIn" in own,
			},
		);
	}
	const isSameTap = () => Date.now() - movedAt.current < SAME_TAP_MS;
	const follow = (next: string) =>
		go({ text: next, item: null }, { replace: isOpen, typedIn: id });
	// Not while the address is on its way elsewhere: that would be called off.
	const isBusy =
		!isOpen ||
		hash !== "" ||
		(destination !== undefined && readState(destination.state).typedIn !== id);
	const followRef = useRef(follow);
	useEffect(() => {
		followRef.current = follow;
	});
	const isAhead = typed !== null && typed !== asked?.text;
	useEffect(() => {
		if (!isAhead || isBusy) return;
		timer.current = setTimeout(() => followRef.current(typed), PAUSE_MS);
		return () => clearTimeout(timer.current);
	}, [typed, isAhead, isBusy]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new address is there
	useEffect(() => {
		isOpening.current = false;
	}, [key]);
	function open(start: string) {
		if (isOpen || isOpening.current) return;
		isOpening.current = true;
		follow(start);
	}

	async function pick(next: string, item: string) {
		if (isSameTap()) return;
		// Beside the list there is nothing to go back to: it is still there.
		if (isDeskNow()) return go({ text: next, item }, { replace: true });
		movedAt.current = Date.now();
		inputRef.current?.blur();
		// What one goes back to is the list that was tapped.
		if (isAhead) await follow(text);
		go({ text: next, item }, { isPick: true });
	}
	function leave() {
		if (isSameTap()) return;
		clearTimeout(timer.current);
		setTyped(null);
		// Off the box on a phone, which puts the keyboard away.
		if (!isDeskNow()) inputRef.current?.blur();
		if (isStart || findDepth === 0) return go(null, { replace: true });
		movedAt.current = Date.now();
		navigate(-findDepth);
	}

	return {
		inputRef,
		isOpen,
		/** A key was pressed that the address doesn't have yet, even to open it. */
		isAhead,
		text,
		/** The result that was picked, until something else is typed. */
		item: isAhead ? null : (asked?.item ?? null),
		/** `start` is a text to begin from. */
		open: (start = "") => {
			if (!isSameTap()) open(start);
		},
		type: (next: string) => {
			setTyped(next);
			open(next);
		},
		submit: () => {
			if (!isOpen || isAhead) follow(text);
			if (!isDeskNow()) inputRef.current?.blur();
		},
		/** Empties the box. Empty already, or with the page beside it, it closes. */
		clear: () => {
			if (text === "" || isDeskNow()) return leave();
			setTyped("");
			follow("");
			inputRef.current?.focus();
		},
		leave,
		/** One of the results, for what is in the box. */
		pick: (thing: Thing) => pick(text, thing.key),
		/** One that was offered: its name goes into the box too. */
		look: (thing: Thing) => pick(thing.name, thing.key),
		/** Back from a result to all of them. */
		unpick: () => {
			if (isSameTap()) return;
			if (!isPick) return go({ text, item: null }, { replace: true });
			movedAt.current = Date.now();
			navigate(-1);
		},
	};
}

export type Find = ReturnType<typeof useFind>;
