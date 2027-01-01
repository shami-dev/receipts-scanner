import { describe, expect, it } from "vitest";
import {
	detectPaperBounds,
	findPaper,
	findPrint,
	findRows,
	otsuThreshold,
	toLuminance,
} from "./paper-bounds";

const DARK = 40;
const LIGHT = 220;

/** A `width × height` luminance grid of `background`, with a `fill` rectangle
 * spanning columns `x0…x1` and rows `y0…y1` (end-exclusive). */
function photo(
	width: number,
	height: number,
	rect: { x0: number; x1: number; y0: number; y1: number },
	{ background = DARK, fill = LIGHT } = {},
): Uint8Array {
	const gray = new Uint8Array(width * height).fill(background);
	for (let y = rect.y0; y < rect.y1; y++) {
		for (let x = rect.x0; x < rect.x1; x++) gray[y * width + x] = fill;
	}
	return gray;
}

describe("toLuminance", () => {
	it("weights red, green and blue per Rec. 601 and ignores alpha", () => {
		expect([
			...toLuminance([255, 255, 255, 0, 0, 0, 0, 255, 255, 0, 0, 255]),
		]).toEqual([255, 0, 76]);
	});
});

describe("otsuThreshold", () => {
	it("cuts between two clusters", () => {
		const t = otsuThreshold([
			...Array(50).fill(DARK),
			...Array(50).fill(LIGHT),
		]);
		expect(t).toBeGreaterThanOrEqual(DARK);
		expect(t).toBeLessThan(LIGHT);
	});
});

describe("detectPaperBounds", () => {
	it("finds a light strip on a dark table, padded a little", () => {
		// 100 × 100, paper in columns 30–64 and rows 10–89.
		const bounds = detectPaperBounds(
			photo(100, 100, { x0: 30, x1: 65, y0: 10, y1: 90 }),
			100,
			100,
		);
		expect(bounds).not.toBeNull();
		expect(bounds?.left).toBeCloseTo(0.28);
		expect(bounds?.right).toBeCloseTo(0.67);
		expect(bounds?.top).toBeCloseTo(0.08);
		expect(bounds?.bottom).toBeCloseTo(0.92);
	});

	it("keeps the padded box inside the photo", () => {
		const bounds = detectPaperBounds(
			photo(100, 100, { x0: 0, x1: 40, y0: 0, y1: 100 }),
			100,
			100,
		);
		expect(bounds?.left).toBe(0);
		expect(bounds?.right).toBeCloseTo(0.42);
		expect(bounds?.top).toBe(0);
		expect(bounds?.bottom).toBe(1);
	});

	it("survives dark print on the paper — the margins keep it one region", () => {
		const gray = photo(100, 100, { x0: 30, x1: 65, y0: 10, y1: 90 });
		for (let y = 20; y < 80; y += 4) {
			for (let x = 34; x < 61; x++) gray[y * 100 + x] = DARK;
		}
		const bounds = detectPaperBounds(gray, 100, 100);
		expect(bounds?.left).toBeCloseTo(0.28);
		expect(bounds?.right).toBeCloseTo(0.67);
	});

	it("picks the largest light region over a smaller glare patch", () => {
		const gray = photo(100, 100, { x0: 40, x1: 70, y0: 0, y1: 100 });
		for (let y = 5; y < 15; y++) {
			for (let x = 2; x < 12; x++) gray[y * 100 + x] = LIGHT;
		}
		const bounds = detectPaperBounds(gray, 100, 100);
		expect(bounds?.left).toBeCloseTo(0.38);
		expect(bounds?.right).toBeCloseTo(0.72);
	});

	it("gives up on low contrast — white paper on a white table", () => {
		expect(
			detectPaperBounds(
				photo(
					100,
					100,
					{ x0: 30, x1: 65, y0: 10, y1: 90 },
					{ background: 200 },
				),
				100,
				100,
			),
		).toBeNull();
	});

	it("gives up when the paper already spans nearly the whole width", () => {
		expect(
			detectPaperBounds(
				photo(100, 100, { x0: 5, x1: 95, y0: 0, y1: 100 }),
				100,
				100,
			),
		).toBeNull();
	});

	it("gives up when the light region is too small to be the receipt", () => {
		expect(
			detectPaperBounds(
				photo(100, 100, { x0: 10, x1: 20, y0: 10, y1: 30 }),
				100,
				100,
			),
		).toBeNull();
	});

	it("gives up on a flat image or one shorter than its stated size", () => {
		expect(
			detectPaperBounds(new Uint8Array(100).fill(LIGHT), 10, 10),
		).toBeNull();
		expect(detectPaperBounds(new Uint8Array(10), 10, 10)).toBeNull();
	});
});

describe("findPaper", () => {
	it("gives the edges themselves, of paper that fills the photo too", () => {
		const bounds = findPaper(
			photo(100, 100, { x0: 5, x1: 95, y0: 10, y1: 90 }),
			100,
			100,
		);
		expect(bounds?.left).toBeCloseTo(0.05);
		expect(bounds?.right).toBeCloseTo(0.95);
		expect(bounds?.top).toBeCloseTo(0.1);
		expect(bounds?.bottom).toBeCloseTo(0.9);
	});

	it("gives up on low contrast as well", () => {
		expect(findPaper(new Uint8Array(10_000).fill(LIGHT), 100, 100)).toBeNull();
	});
});

describe("findPrint", () => {
	/** Lines of "letters" from `x0` to `x1`, on a table as light as the paper. */
	const printed = (x0: number, x1: number, rows = 60) => {
		const gray = new Uint8Array(200 * 300).fill(LIGHT);
		for (let line = 0; line < rows; line++) {
			for (let x = x0; x < x1; x += 4) {
				gray[(20 + line * 4) * 200 + x] = DARK;
			}
		}
		return gray;
	};

	it("finds the width of the print where the paper doesn't stand out", () => {
		const gray = printed(60, 140);
		expect(findPaper(gray, 200, 300)).toMatchObject({ left: 0, right: 1 });
		const print = findPrint(gray, 200, 300);
		expect(print?.left).toBeCloseTo(0.27, 1);
		expect(print?.right).toBeCloseTo(0.72, 1);
	});

	it("says nothing with little print, or print all across", () => {
		expect(findPrint(printed(60, 140, 5), 200, 300)).toBeNull();
		expect(findPrint(printed(4, 196), 200, 300)).toBeNull();
		expect(findPrint(new Uint8Array(6e4).fill(LIGHT), 200, 300)).toBeNull();
	});
});

describe("findRows", () => {
	it("finds the lines with print in a column, and not a rule across", () => {
		const gray = new Uint8Array(200 * 300).fill(LIGHT);
		const ink = (y0: number, y1: number, x0: number, x1: number) => {
			for (let y = y0; y < y1; y++) gray.fill(DARK, y * 200 + x0, y * 200 + x1);
		};
		ink(20, 30, 20, 190); // a price and its name
		ink(40, 50, 20, 150); // a name alone
		ink(60, 62, 0, 200); // a rule
		ink(80, 96, 170, 190); // a total
		const paper = { left: 0, right: 1, top: 0, bottom: 1 };
		expect(
			findRows(gray, 200, 300, { paper, left: 0.85, right: 0.95 }),
		).toEqual([
			{ middle: 0.125, tall: 0.05 },
			{ middle: 0.44, tall: 0.08 },
		]);
	});
});
