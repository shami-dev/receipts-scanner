import type { SVGProps } from "react";

/**
 * The 2027 design's own line icons, for the menu and the pages redesigned after
 * it. Not in `icons.tsx`: that file is Phosphor's bold weight and nothing else,
 * which `icons.test.tsx` checks. Drawn on a 24px grid in the text's colour;
 * size them with a class, and thicken one with `strokeWidth`.
 */
type LineIconProps = Omit<SVGProps<SVGSVGElement>, "children" | "d">;

export type LineIcon = (props: LineIconProps) => React.ReactElement;

function lineIcon(d: string, defaultStroke = 2): LineIcon {
	return function LineIconGlyph({ strokeWidth = defaultStroke, ...props }) {
		return (
			<svg
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth={strokeWidth}
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
				{...props}
			>
				<path d={d} />
			</svg>
		);
	};
}

export const BackLine = lineIcon("M15 5.5L8.5 12l6.5 6.5", 2.4);
export const BarsLine = lineIcon(
	"M4 20h16M5 20v-5h4.5v5M9.5 15v-5H14v10M14 10V4h4.5v16",
);
export const BinLine = lineIcon(
	"M4 7h16M9 7V4h6v3M6 7v13h12V7M10 11v5M14 11v5",
	1.9,
);
export const CalendarLine = lineIcon(
	"M4 6.5h16v14H4zM4 10.5h16M8 3.5v4M16 3.5v4",
);
export const CameraLine = lineIcon(
	"M4 7.5h3.5L9 5h6l1.5 2.5H20v11.5H4zM8.5 13a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0",
	1.9,
);
export const CheckLine = lineIcon("M5 12.5l4.5 4.5L19 7.5", 2.4);
export const CopyLine = lineIcon("M8.5 8.5h11v11h-11zM15.5 5v-.5h-11v11H5");
export const CrossLine = lineIcon("M6 6l12 12M18 6L6 18", 2.6);
export const DownArrowLine = lineIcon("M12 5v13M6.5 12.5L12 18l5.5-5.5", 2.4);
export const DownLine = lineIcon("M6 9.5l6 6 6-6", 2.4);
export const EnvelopeLine = lineIcon(
	"M3.5 6h17v12.5h-17zM3.5 7l8.5 6.5L20.5 7",
	1.9,
);
export const ExitLine = lineIcon(
	"M10 4.5H4.5v15H10M10 12h10M16.5 8.5L20 12l-3.5 3.5",
	1.9,
);
export const ExpandLine = lineIcon(
	"M14 4.5h5.5V10M19 5l-6 6M10 19.5H4.5V14M5 19l6-6",
	2.2,
);
export const ExportLine = lineIcon(
	"M12 15V4M7.5 8L12 3.5 16.5 8M8 11.5H5v9h14v-9h-3",
	1.9,
);
export const GlassLine = lineIcon(
	"M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5",
	2.2,
);
export const GoLine = lineIcon("M9 5.5l6.5 6.5L9 18.5", 2.6);
export const InfoLine = lineIcon(
	"M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M12 11v5M12 8v.01",
	1.9,
);
export const MinusLine = lineIcon("M5 12h14", 2.4);
export const MoonLine = lineIcon(
	"M12 3.5a6.5 6.5 0 0 0 8.5 8.5 8.5 8.5 0 1 1-8.5-8.5z",
);
export const PencilLine = lineIcon("M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5z");
export const PersonLine = lineIcon(
	"M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0M6.3 18.5c1-2.6 3-4 5.7-4s4.7 1.4 5.7 4",
	1.8,
);
export const PicturesLine = lineIcon(
	"M4 5h16v14H4zM4 16l4.5-4.5 4 4 2.5-2.5 5 5M14.3 9.2a1.2 1.2 0 1 0 2.4 0 1.2 1.2 0 1 0-2.4 0",
	1.9,
);
export const PinLine = lineIcon(
	"M12 21c4.5-5 7-8.5 7-12a7 7 0 0 0-14 0c0 3.5 2.5 7 7 12zM9.7 9a2.3 2.3 0 1 0 4.6 0 2.3 2.3 0 1 0-4.6 0",
);
export const PlusLine = lineIcon("M12 5v14M5 12h14", 2.4);
export const PriceLine = lineIcon("M4 4v16h16M7 14l4-4 3.5 3.5L20 8");
export const ReceiptLine = lineIcon(
	"M4 4.5h16v15l-2.7-1.7-2.6 1.7-2.7-1.7-2.7 1.7-2.6-1.7L4 19.5zM8 9h8M8 13h8",
);
export const ScreenLine = lineIcon("M4 5h16v11.5H4zM9.5 20h5");
export const SlipLine = lineIcon(
	"M5 3.5h14v17l-2.3-1.5-2.4 1.5L12 19l-2.3 1.5L7.3 19 5 20.5zM8.5 8h7M8.5 12h7",
);
export const SunLine = lineIcon(
	"M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4",
);
export const TrayLine = lineIcon(
	"M4.5 4.5h15v15h-15zM4.5 14H8c.5 1.6 2 2.5 4 2.5s3.5-.9 4-2.5h3.5",
);
export const UpDownLine = lineIcon(
	"M12 4v16M7.5 8.5L12 4l4.5 4.5M7.5 15.5L12 20l4.5-4.5",
	2.2,
);
