import {
	BarsLine,
	type LineIcon,
	PriceLine,
	ReceiptLine,
	TrayLine,
} from "~/components/line-icons";
import { describeCount } from "~/lib/format";

/**
 * The app's four pages, in both bars. Ordered by the job each does: understand
 * (Dashboard, then Prices, the same question per product), look up (Receipts),
 * settle (To review). On a phone Add stands in the middle, after the second.
 */
export const PAGE_LINKS: readonly {
	to: string;
	label: string;
	icon: LineIcon;
	/** Carries the count of receipts that wait. */
	counts?: boolean;
}[] = [
	{ to: "/dashboard", label: "Dashboard", icon: BarsLine },
	{ to: "/prices", label: "Prices", icon: PriceLine },
	{ to: "/receipts", label: "Receipts", icon: ReceiptLine },
	{ to: "/to-review", label: "To review", icon: TrayLine, counts: true },
];

/** The link's name for a screen reader, when a count stands beside it. */
export function pageLinkName(label: string, waiting: number) {
	return waiting > 0
		? `${label}, ${describeCount(waiting, "receipt")}`
		: undefined;
}
