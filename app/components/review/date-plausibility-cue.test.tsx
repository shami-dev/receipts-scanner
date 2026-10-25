import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DatePlausibilityCue, SwappedDateCue } from "./date-plausibility-cue";

/** Server-rendered markup only, as in `item-summary.test.tsx`. */
const IN_RANGE = { inRange: true, minYear: 2000, maxYear: 2026 };
const OUT_OF_RANGE = { inRange: false, minYear: 2000, maxYear: 2026 };
const noop = () => undefined;

function render(
	transactionDate: string,
	suggestion: string | null,
	yearCheck = IN_RANGE,
): string {
	return renderToStaticMarkup(
		<DatePlausibilityCue
			transactionDate={transactionDate}
			yearCheck={yearCheck}
			suggestion={suggestion}
			onUseSuggestion={noop}
			onLeaveAsIs={noop}
		/>,
	);
}

describe("DatePlausibilityCue", () => {
	it("offers the swapped date beside It's correct", () => {
		const html = render("2020-08-26T10:15:00", "2026-08-20T10:15:00");
		expect(html).toContain("We read the transaction date as 26/08/2020.");
		expect(html).toContain("it would be 20/08/2026");
		expect(html).toContain("Use 20/08/2026");
		expect(html).toContain("It&#x27;s correct");
	});

	it("keeps the plain warning when there's no swap to offer", () => {
		const html = render("2019-01-01T00:00:00", null);
		expect(html).toContain("correct it if it&#x27;s wrong");
		expect(html).not.toContain("Use ");
	});

	it("offers the swap on a date that can't be saved, still with no way past", () => {
		const html = render(
			"2028-08-26T10:15:00",
			"2026-08-28T10:15:00",
			OUT_OF_RANGE,
		);
		expect(html).toContain("This date can&#x27;t be saved");
		expect(html).toContain("Use 28/08/2026");
		expect(html).not.toContain("It&#x27;s correct");
	});

	it("shows no actions on a date that can't be saved with no swap", () => {
		const html = render("0309-08-27T12:00:00", null, OUT_OF_RANGE);
		expect(html).not.toContain("<button");
	});
});

describe("SwappedDateCue", () => {
	const swap = {
		read: "2019-09-26T18:42:00",
		suggested: "2026-09-19T18:42:00",
	};

	function renderSwap(canUseRead: boolean): string {
		return renderToStaticMarkup(
			<SwappedDateCue
				swap={swap}
				canUseRead={canUseRead}
				onConfirm={noop}
				onUseRead={noop}
			/>,
		);
	}

	it("names both dates and leads with It's correct", () => {
		const html = renderSwap(true);
		expect(html).toContain("We read the transaction date as 26/09/2019.");
		expect(html).toContain("so we changed it to 19/09/2026");
		expect(html.indexOf("It&#x27;s correct")).toBeLessThan(
			html.indexOf("Use 26/09/2019"),
		);
	});

	it("offers no way back to a read date that couldn't be saved", () => {
		const html = renderSwap(false);
		expect(html).toContain("It&#x27;s correct");
		expect(html).not.toContain("Use ");
	});
});
