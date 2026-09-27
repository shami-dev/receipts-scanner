/**
 * The app's icon set — a thin re-export layer over Phosphor.
 *
 * Everything is imported from `@phosphor-icons/react/dist/ssr/*` (one file per
 * glyph, the SSR build): the SSR variants render a plain `<svg>` via `forwardRef`
 * + `createElement` with no React context and no hooks, so they are safe through
 * this SSR app's render and can't trip the dual-React "Invalid hook call" the
 * barrel entry risks. Per-file paths also keep the dev bundler from transpiling
 * all ~9,000 icon modules.
 *
 * No `vite.config.ts` `optimizeDeps.include` entry is needed (unlike the
 * `react-day-picker` / `date-fns` trio): every import below is static and
 * reachable from this module, so esbuild's dep scan pre-bundles them in the
 * first optimize pass — no mid-session discovery, no React re-hash.
 *
 * Import glyphs from here, never straight from the package, so the set stays
 * small and swappable. Every export goes through `withWeight`, which defaults
 * `weight` to `"bold"` — the app's stroke weight, set once here rather than
 * repeated as a prop at every call site. Phosphor icons take `currentColor` and
 * `1em` by default; size them with `className` (`h-4 w-4`) like any other
 * element.
 *
 * Accessibility: these render a bare `<svg>` with no accessible name and — since
 * they are components, not literal `<svg>` JSX — Biome's `noSvgWithoutTitle` does
 * not see them. So every icon here must either sit behind a labelled control
 * (`aria-label` on the button/link) with `aria-hidden` on the icon, or, if it is
 * genuinely the only label, carry its own `role="img"` + `aria-label`. Passing
 * Phosphor's `alt` prop is not enough — it only injects a `<title>`, which AT
 * announce inconsistently.
 */

import type { Icon, IconProps } from "@phosphor-icons/react/dist/lib/types";
import { ArrowDown } from "@phosphor-icons/react/dist/ssr/ArrowDown";
import { ArrowUp } from "@phosphor-icons/react/dist/ssr/ArrowUp";
import { CalendarBlank } from "@phosphor-icons/react/dist/ssr/CalendarBlank";
import { Camera } from "@phosphor-icons/react/dist/ssr/Camera";
import { CaretDown } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRight } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { ChartBar } from "@phosphor-icons/react/dist/ssr/ChartBar";
import { ChartLine } from "@phosphor-icons/react/dist/ssr/ChartLine";
import { Check } from "@phosphor-icons/react/dist/ssr/Check";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr/CheckCircle";
import { CloudArrowUp } from "@phosphor-icons/react/dist/ssr/CloudArrowUp";
import { Copy } from "@phosphor-icons/react/dist/ssr/Copy";
import { Envelope } from "@phosphor-icons/react/dist/ssr/Envelope";
import { Equals } from "@phosphor-icons/react/dist/ssr/Equals";
import { ExclamationMark } from "@phosphor-icons/react/dist/ssr/ExclamationMark";
import { File } from "@phosphor-icons/react/dist/ssr/File";
import { Funnel } from "@phosphor-icons/react/dist/ssr/Funnel";
import { Info } from "@phosphor-icons/react/dist/ssr/Info";
import { List } from "@phosphor-icons/react/dist/ssr/List";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { Monitor } from "@phosphor-icons/react/dist/ssr/Monitor";
import { Moon } from "@phosphor-icons/react/dist/ssr/Moon";
import { Receipt } from "@phosphor-icons/react/dist/ssr/Receipt";
import { SignOut } from "@phosphor-icons/react/dist/ssr/SignOut";
import { Sparkle } from "@phosphor-icons/react/dist/ssr/Sparkle";
import { Sun } from "@phosphor-icons/react/dist/ssr/Sun";
import { Trash } from "@phosphor-icons/react/dist/ssr/Trash";
import { Tray } from "@phosphor-icons/react/dist/ssr/Tray";
import { UserCircle } from "@phosphor-icons/react/dist/ssr/UserCircle";
import { Warning } from "@phosphor-icons/react/dist/ssr/Warning";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import { XCircle } from "@phosphor-icons/react/dist/ssr/XCircle";
import { forwardRef } from "react";

export type { Icon } from "@phosphor-icons/react/dist/lib/types";

function withWeight(Base: Icon): Icon {
	return forwardRef<SVGSVGElement, IconProps>(
		function WeightedIcon(props, ref) {
			return <Base ref={ref} weight="bold" {...props} />;
		},
	);
}

export const ArrowDownIcon = withWeight(ArrowDown);
export const ArrowUpIcon = withWeight(ArrowUp);
export const CalendarBlankIcon = withWeight(CalendarBlank);
export const CameraIcon = withWeight(Camera);
export const CaretDownIcon = withWeight(CaretDown);
export const CaretLeftIcon = withWeight(CaretLeft);
export const CaretRightIcon = withWeight(CaretRight);
export const ChartBarIcon = withWeight(ChartBar);
export const ChartLineIcon = withWeight(ChartLine);
export const CheckIcon = withWeight(Check);
export const CheckCircleIcon = withWeight(CheckCircle);
export const CloudArrowUpIcon = withWeight(CloudArrowUp);
export const CopyIcon = withWeight(Copy);
export const EnvelopeIcon = withWeight(Envelope);
export const EqualsIcon = withWeight(Equals);
export const ExclamationMarkIcon = withWeight(ExclamationMark);
export const FileIcon = withWeight(File);
export const FunnelIcon = withWeight(Funnel);
export const InfoIcon = withWeight(Info);
export const ListIcon = withWeight(List);
export const MagnifyingGlassIcon = withWeight(MagnifyingGlass);
export const MonitorIcon = withWeight(Monitor);
export const MoonIcon = withWeight(Moon);
export const ReceiptIcon = withWeight(Receipt);
export const SignOutIcon = withWeight(SignOut);
export const SparkleIcon = withWeight(Sparkle);
export const SunIcon = withWeight(Sun);
export const TrashIcon = withWeight(Trash);
export const TrayIcon = withWeight(Tray);
export const UserCircleIcon = withWeight(UserCircle);
export const WarningIcon = withWeight(Warning);
export const XIcon = withWeight(X);
export const XCircleIcon = withWeight(XCircle);
