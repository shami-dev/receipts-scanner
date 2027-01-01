import { type RefObject, useEffect, useState } from "react";
import { Link } from "react-router";
import { DownLine } from "~/components/line-icons";

export type PolicySection = { id: string; title: string };

/**
 * The contents beside the text, where there is room for them (from `desk`).
 * They mark the section being read.
 */
export function ContentsAside({
	sections,
	policy,
}: {
	sections: readonly PolicySection[];
	policy: RefObject<HTMLElement | null>;
}) {
	const { current, pick } = useCurrentSection(sections, policy);
	return (
		<nav aria-label="On this page" className="policy-aside">
			<p className="px-3 pb-1 font-semibold text-ink">On this page</p>
			{sections.map(({ id, title }) => (
				<Link
					key={id}
					to={`#${id}`}
					aria-current={id === current ? "true" : undefined}
					onClick={() => {
						pick(id);
						focusSection(id);
					}}
					className="press-ink flex min-h-10 items-center text-balance rounded-key px-3 py-1 leading-5 hover:text-ink aria-[current]:bg-paper aria-[current]:font-semibold aria-[current]:text-ink"
				>
					{title}
				</Link>
			))}
		</nav>
	);
}

/** The same on a smaller screen: a button under the title that opens them. */
export function ContentsButton({
	sections,
}: {
	sections: readonly PolicySection[];
}) {
	const [isOpen, setIsOpen] = useState(false);
	return (
		<div className="mt-5 desk:hidden">
			<button
				type="button"
				aria-expanded={isOpen}
				aria-controls="contents"
				onClick={() => setIsOpen(!isOpen)}
				className="press-ink group flex h-12 w-full cursor-pointer items-center justify-between rounded-key bg-page px-3 font-semibold text-ink"
			>
				On this page
				<DownLine className="size-5 transition-[rotate] group-aria-expanded:rotate-180 motion-reduce:transition-none" />
			</button>
			<nav
				id="contents"
				aria-label="On this page"
				hidden={!isOpen}
				className="pt-2"
			>
				{sections.map(({ id, title }) => (
					<Link
						key={id}
						to={`#${id}`}
						onClick={() => {
							setIsOpen(false);
							focusSection(id);
						}}
						className="press-ink flex min-h-11 items-center rounded-key px-3 text-ink"
					>
						{title}
					</Link>
				))}
			</nav>
		</div>
	);
}

/** A keyboard and a screen reader go on from there. The link does the scrolling. */
const focusSection = (id: string) =>
	document.getElementById(id)?.focus({ preventScroll: true });

/** What ends the reader's hold on a section they picked: scrolling on. */
const MOVES = ["wheel", "touchmove", "keydown"] as const;

/**
 * The section in the upper part of the window. One that was picked stays marked
 * until the reader moves on, as a short one near the end never gets up there;
 * and at the end of the text it is the last one.
 */
function useCurrentSection(
	sections: readonly PolicySection[],
	policy: RefObject<HTMLElement | null>,
) {
	const [read, setRead] = useState(sections[0]?.id);
	const [picked, setPicked] = useState<string | null>(null);

	useEffect(() => {
		const root = policy.current;
		if (!root) return;
		const inView = new Set<string>();
		let isAtEnd = false;
		const mark = () => {
			const id = isAtEnd
				? sections.at(-1)?.id
				: sections.find((section) => inView.has(section.id))?.id;
			if (id) setRead(id);
		};
		const reading = new IntersectionObserver(
			(entries) => {
				for (const { target, isIntersecting } of entries) {
					if (isIntersecting) inView.add(target.id);
					else inView.delete(target.id);
				}
				mark();
			},
			{ rootMargin: "-20% 0px -60% 0px" },
		);
		for (const section of root.querySelectorAll("section")) {
			reading.observe(section);
		}
		const ending = new IntersectionObserver(
			(entries) => {
				isAtEnd = entries.at(-1)?.isIntersecting ?? false;
				mark();
			},
			{ threshold: 1 },
		);
		if (root.lastElementChild) ending.observe(root.lastElementChild);
		return () => {
			reading.disconnect();
			ending.disconnect();
		};
	}, [sections, policy]);

	useEffect(() => {
		if (picked === null) return;
		const moveOn = () => setPicked(null);
		for (const move of MOVES) {
			window.addEventListener(move, moveOn, { passive: true });
		}
		return () => {
			for (const move of MOVES) window.removeEventListener(move, moveOn);
		};
	}, [picked]);

	return { current: picked ?? read, pick: setPicked };
}
