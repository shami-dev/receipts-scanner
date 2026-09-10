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
 * small and swappable. Phosphor icons take `currentColor` and `1em` by default;
 * size them with `className` (`h-4 w-4`) like any other element.
 *
 * Accessibility: these render a bare `<svg>` with no accessible name and — since
 * they are components, not literal `<svg>` JSX — Biome's `noSvgWithoutTitle` does
 * not see them. So every icon here must either sit behind a labelled control
 * (`aria-label` on the button/link) with `aria-hidden` on the icon, or, if it is
 * genuinely the only label, carry its own `role="img"` + `aria-label`. Passing
 * Phosphor's `alt` prop is not enough — it only injects a `<title>`, which AT
 * announce inconsistently.
 */
export type { Icon } from "@phosphor-icons/react/dist/lib/types";
export { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
export { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
export { ChartBarIcon } from "@phosphor-icons/react/dist/ssr/ChartBar";
export { CloudArrowUpIcon } from "@phosphor-icons/react/dist/ssr/CloudArrowUp";
export { MonitorIcon } from "@phosphor-icons/react/dist/ssr/Monitor";
export { MoonIcon } from "@phosphor-icons/react/dist/ssr/Moon";
export { SparkleIcon } from "@phosphor-icons/react/dist/ssr/Sparkle";
export { SunIcon } from "@phosphor-icons/react/dist/ssr/Sun";
export { WarningIcon } from "@phosphor-icons/react/dist/ssr/Warning";
export { XIcon } from "@phosphor-icons/react/dist/ssr/X";
