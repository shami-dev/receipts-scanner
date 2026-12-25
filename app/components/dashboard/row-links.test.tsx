import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import type { StoreTableRow } from "~/lib/store-chain";
import { StoreList } from "./store-list";
import { ItemList } from "./subcategory-list";

/** The dashboard's rows that open receipts: the whole row, through one link. */

const period = { rangeParam: "last-month", customFrom: "", customTo: "" };

/** The link itself stretches; `row-link-host` alone leaves the row dead. */
const STRETCHED_LINK = /<a [^>]*class="(?:[^"]* )?row-link[ "]/;

function renderRows(element: ReactElement): string[] {
	const Stub = createRoutesStub([{ path: "/", Component: () => element }]);
	const html = renderToStaticMarkup(<Stub />);
	return html.split("<li").slice(1);
}

describe("StoreList", () => {
	const store = (name: string, grouped: boolean): StoreTableRow => ({
		name,
		grouped,
		shopCount: 1,
		rank: grouped ? null : 1,
		totalCents: 1000,
		receiptCount: 2,
		sharePercent: 50,
	});

	it("opens a store's receipts from the whole row, but not a grouped row", () => {
		const [named, grouped] = renderRows(
			<StoreList
				rows={[store("MERCADO VERDE", false), store("Independent", true)]}
				period={period}
			/>,
		);
		expect(named).toContain("row-link-host");
		expect(named).toMatch(STRETCHED_LINK);
		expect(named.match(/<a /g)).toHaveLength(1);
		expect(named).toContain("chain=MERCADO+VERDE");
		expect(grouped).not.toContain("row-link");
		expect(grouped).not.toContain("<a ");
	});
});

describe("ItemList", () => {
	it("opens a product's receipts from the whole row, and names the product", () => {
		const items = Array.from({ length: 9 }, (_, i) => ({
			id: `type-${i}`,
			name: `Product ${i}`,
			totalCents: 100,
			purchaseCount: 1,
		}));
		const rows = renderRows(
			<ItemList
				expansion={{ status: "ready", items }}
				period={period}
				onRetry={() => undefined}
			/>,
		);
		expect(rows[0]).toContain("row-link-host");
		expect(rows[0]).toMatch(STRETCHED_LINK);
		expect(rows[0].match(/<a /g)).toHaveLength(1);
		expect(rows[0]).toContain("productType=type-0");
		expect(rows[0].replace(/<[^>]*>/g, "")).toContain(
			"View receipt for Product 0",
		);
		// "+1 more product" leads nowhere.
		expect(rows.at(-1)).toContain("+1 more product");
		expect(rows.at(-1)).not.toContain("row-link");
	});
});
