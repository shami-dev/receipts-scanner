import { useEffect, useRef, useState } from "react";
import { InsightCard } from "~/components/dashboard/insight-card";
import type { Card, CardId } from "~/lib/insights/types";

/** Cards that fill a row together, and about how tall that row is. */
interface Block {
	cards: Card[];
	height: number;
}

const HEIGHTS: Partial<Record<CardId, number>> = {
	meat: 290,
	stores: 260,
	biggest: 290,
	nuts: 270,
	plants: 110,
	streak: 120,
	moves: 200,
	hint: 70,
};
const OTHER_HEIGHT = 130;

export function toBlocks(cards: readonly Card[]): Block[] {
	const blocks: Block[] = [];
	for (let at = 0; at < cards.length; ) {
		const { id, size } = cards[at];
		const count = size === "tall" ? 3 : size === "square" ? 2 : 1;
		blocks.push({
			cards: cards.slice(at, at + count),
			height: count > 1 ? (count - 1) * 152 : (HEIGHTS[id] ?? OTHER_HEIGHT),
		});
		at += count;
	}
	return blocks;
}

/** Each block in turn goes to the shortest column, so that they end level. */
export function toColumns(
	blocks: readonly Block[],
	count: number,
): { block: Block; order: number }[][] {
	const columns = Array.from(
		{ length: Math.max(1, Math.min(count, blocks.length)) },
		() => ({ height: 0, blocks: [] as { block: Block; order: number }[] }),
	);
	for (const [order, block] of blocks.entries()) {
		const shortest = columns.reduce((best, column) =>
			column.height < best.height - 1 ? column : best,
		);
		shortest.height += block.height;
		shortest.blocks.push({ block, order });
	}
	return columns.map(({ blocks }) => blocks);
}

const columnsFor = (width: number): number =>
	width < 560 ? 1 : width < 1100 ? 2 : 3;

/**
 * The cards in as many columns as there is room for. Until that is measured
 * there are two, which the stylesheet folds into one on a phone (`order` keeps
 * the cards in theirs), so nothing moves when the page's script starts.
 */
export function CardColumns({ cards }: { cards: readonly Card[] }) {
	const ref = useRef<HTMLDivElement>(null);
	const [count, setCount] = useState(2);

	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		const observer = new ResizeObserver(([entry]) =>
			setCount(columnsFor(entry.contentRect.width)),
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	return (
		<div ref={ref} className="dash-columns">
			{toColumns(toBlocks(cards), count).map((column) => (
				<div key={column[0]?.order} className="dash-column">
					{column.map(({ block, order }) => (
						<div key={block.cards[0].id} className="board" style={{ order }}>
							<div>
								{block.cards.map((card) => (
									<InsightCard key={card.id} card={card} />
								))}
							</div>
						</div>
					))}
				</div>
			))}
		</div>
	);
}
