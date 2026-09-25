import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
	CalendarBlankIcon,
	CaretDownIcon,
	CaretLeftIcon,
	CaretRightIcon,
	ChartBarIcon,
	ChartLineIcon,
	CheckIcon,
	CloudArrowUpIcon,
	EnvelopeIcon,
	type Icon,
	MonitorIcon,
	MoonIcon,
	ReceiptIcon,
	SignOutIcon,
	SparkleIcon,
	SunIcon,
	UserCircleIcon,
	WarningIcon,
	XCircleIcon,
	XIcon,
} from "./icons";

/**
 * Every export here goes through `withWeight`, which defaults `weight` to
 * `"bold"`. Verify that by comparing each icon's default render against an
 * explicit `weight="bold"` render (equal) and an explicit `weight="regular"`
 * render (different) — catches a glyph that was re-exported straight from
 * Phosphor and skipped the wrapper.
 */
const ICONS: [string, Icon][] = [
	["CalendarBlankIcon", CalendarBlankIcon],
	["CaretDownIcon", CaretDownIcon],
	["CaretLeftIcon", CaretLeftIcon],
	["CaretRightIcon", CaretRightIcon],
	["ChartBarIcon", ChartBarIcon],
	["ChartLineIcon", ChartLineIcon],
	["CheckIcon", CheckIcon],
	["CloudArrowUpIcon", CloudArrowUpIcon],
	["EnvelopeIcon", EnvelopeIcon],
	["MonitorIcon", MonitorIcon],
	["MoonIcon", MoonIcon],
	["ReceiptIcon", ReceiptIcon],
	["SignOutIcon", SignOutIcon],
	["SparkleIcon", SparkleIcon],
	["SunIcon", SunIcon],
	["UserCircleIcon", UserCircleIcon],
	["WarningIcon", WarningIcon],
	["XCircleIcon", XCircleIcon],
	["XIcon", XIcon],
];

describe("app icon set", () => {
	it.each(ICONS)("%s defaults to bold weight", (_name, Glyph) => {
		const defaultMarkup = renderToStaticMarkup(<Glyph aria-hidden />);
		const boldMarkup = renderToStaticMarkup(
			<Glyph aria-hidden weight="bold" />,
		);
		const regularMarkup = renderToStaticMarkup(
			<Glyph aria-hidden weight="regular" />,
		);

		expect(defaultMarkup).toBe(boldMarkup);
		expect(defaultMarkup).not.toBe(regularMarkup);
	});
});
