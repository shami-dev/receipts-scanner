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
 * small and swappable. Every export goes through `boldOnly`, which sets the
 * app's one stroke weight and takes no `weight` prop: the build drops the other
 * five weights of every glyph (`boldIconsOnly` in `vite.config.ts`), so asking
 * for one would draw nothing. Phosphor icons take `currentColor` and `1em` by
 * default; size them with `className` (`h-4 w-4`) like any other element.
 *
 * Accessibility: these render a bare `<svg>` with no accessible name and — since
 * they are components, not literal `<svg>` JSX — Biome's `noSvgWithoutTitle` does
 * not see them. So every icon here must either sit behind a labelled control
 * (`aria-label` on the button/link) with `aria-hidden` on the icon, or, if it is
 * genuinely the only label, carry its own `role="img"` + `aria-label`. Passing
 * Phosphor's `alt` prop is not enough — it only injects a `<title>`, which AT
 * announce inconsistently.
 */

import type {
	IconProps,
	Icon as PhosphorIcon,
} from "@phosphor-icons/react/dist/lib/types";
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
import { Plus } from "@phosphor-icons/react/dist/ssr/Plus";
import { Receipt } from "@phosphor-icons/react/dist/ssr/Receipt";
import { SignOut } from "@phosphor-icons/react/dist/ssr/SignOut";
import { Sparkle } from "@phosphor-icons/react/dist/ssr/Sparkle";
import { Sun } from "@phosphor-icons/react/dist/ssr/Sun";
import { Tray } from "@phosphor-icons/react/dist/ssr/Tray";
import { UserCircle } from "@phosphor-icons/react/dist/ssr/UserCircle";
import { Warning } from "@phosphor-icons/react/dist/ssr/Warning";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import { XCircle } from "@phosphor-icons/react/dist/ssr/XCircle";
import {
	type ForwardRefExoticComponent,
	forwardRef,
	type RefAttributes,
} from "react";

type BoldIconProps = Omit<IconProps, "weight" | "ref">;

export type Icon = ForwardRefExoticComponent<
	BoldIconProps & RefAttributes<SVGSVGElement>
>;

function boldOnly(Base: PhosphorIcon): Icon {
	return forwardRef<SVGSVGElement, BoldIconProps>(
		function BoldIcon(props, ref) {
			return <Base ref={ref} {...props} weight="bold" />;
		},
	);
}

export const ArrowDownIcon = boldOnly(ArrowDown);
export const ArrowUpIcon = boldOnly(ArrowUp);
export const CalendarBlankIcon = boldOnly(CalendarBlank);
export const CameraIcon = boldOnly(Camera);
export const CaretDownIcon = boldOnly(CaretDown);
export const CaretLeftIcon = boldOnly(CaretLeft);
export const CaretRightIcon = boldOnly(CaretRight);
export const ChartBarIcon = boldOnly(ChartBar);
export const ChartLineIcon = boldOnly(ChartLine);
export const CheckIcon = boldOnly(Check);
export const CloudArrowUpIcon = boldOnly(CloudArrowUp);
export const CopyIcon = boldOnly(Copy);
export const EnvelopeIcon = boldOnly(Envelope);
export const EqualsIcon = boldOnly(Equals);
export const ExclamationMarkIcon = boldOnly(ExclamationMark);
export const FileIcon = boldOnly(File);
export const FunnelIcon = boldOnly(Funnel);
export const InfoIcon = boldOnly(Info);
export const ListIcon = boldOnly(List);
export const MagnifyingGlassIcon = boldOnly(MagnifyingGlass);
export const MonitorIcon = boldOnly(Monitor);
export const MoonIcon = boldOnly(Moon);
export const PlusIcon = boldOnly(Plus);
export const ReceiptIcon = boldOnly(Receipt);
export const SignOutIcon = boldOnly(SignOut);
export const SparkleIcon = boldOnly(Sparkle);
export const SunIcon = boldOnly(Sun);
export const TrayIcon = boldOnly(Tray);
export const UserCircleIcon = boldOnly(UserCircle);
export const WarningIcon = boldOnly(Warning);
export const XIcon = boldOnly(X);
export const XCircleIcon = boldOnly(XCircle);
